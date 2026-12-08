let PIXI = require('pixi.js')
let Phaser = require('phaser')
let {Holistic} = require('@mediapipe/holistic') 
let fs = require('fs');
let tf = require('@tensorflow/tfjs-node');
const path = require('path');
const { ipcRenderer } = require('electron');
let inputs = require('../dist/script/inputs').default;
const {MongoClient, ObjectId} = require('mongodb');

require('../dist/script/js');

let training = {
  width: 1280,
  height: 720,
  PI: Math.PI,
  PI2: Math.PI * 2,
  QuarterPI: Math.PI/4,
  mode: 'collect',
  style: {
    fontFamily: 'Courier',
    fill: 'white',
    fontSize: 20,
    fontWeight: 'bold',
    stroke: 'black',
    strokeThickness: 2,
  },
  config: {

    get gestures() {
      
      let {fulllist, whitelist, blacklist, other} = training.config;
      
      let list = [...fulllist];

      if (other) list.push('other');

      if (whitelist && whitelist.length) list = list.filter(g => whitelist.includes(g));
      if (blacklist && blacklist.length) list = list.filter(g => !blacklist.includes(g));

      return list;

    },
    fulllist: [
      
      'zoom',
      'shoot', 'point', 'tap',
      'shoot2', 'point2', 'tap2',
      'point5',

      // 'palm', 'palmIn', 'left', 'right', 'up', 'down',

      'palm', 'swipe',

      'fist', 'fistIn',
      
      'grab',

      'preSnap', 'snap', 

      'thumb', 'victory', 'okay', 'four', 'oath', 'heart', 

    ],
    whitelist: [
    ],
    blacklist: [
      
      // 'aim', 'shoot', 'point', 'tap',
      'tap',
      'aim2', 'shoot2', 'tap2',
      // 'point5',

      // 'palm', 'in', 'left', 'right', 'up', 'down',
      'palmIn',

      // 'fist', 'hold', 'fistIn',
      
      // 'grab', 'hover', 'hoverUp', 

      // 'preSnap', 'snap', 

      // 'thumb', 'victory', 'okay', 'four', 'oath', 'heart', 'zoom', 

    ],

    quickInit: true,
    trainLoop: 1,
    other: true,
    batchSize: 3000,
    activation: 'relu',
    epochs: 50,
    shape: [1+ 5*9 + 21*3 ],
    units: [80, 40, 20, 10, 5],
    validationSplit: 0.1,
    optimizer: 'adam',
    
    get loss() {
      let {gestures} = training.config;
      if (gestures.length == 2) return 'binaryCrossentropy'
      return 'categoricalCrossentropy'
    },

    // finalActivation: 'sigmoid', // each 0 to 1
    finalActivation: 'softmax', // sum to 1

  },
  gestures: {},
  keys: `\`1234567890qwertyuiop[]asdfghjkl;'\\zxcvbnm,./`,
  get dataCount() {
    
    let {gestures, mode} = this;
    let {batchSize} = this.config;

    let count = 0;
    for (let name in gestures) {
      let gesture = gestures[name];
      let length = gesture.data.length;
      if (mode == 'train' && batchSize && batchSize < length) length = batchSize;
      count += length;
    }
    
    return count;
  }

};

training.init = async function() {

  // connect to mongodb
  let url = 'mongodb://localhost:27017';
  let client = training.mongoClient = new MongoClient(url);
  await client.connect();
  let mongo = training.mongo = client.db('Hands').collection('hands');

  let {mode, width, height, gestures, keys, config, style, Hand} = training;

  // setup camera
  let stream = training.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {width, height}
  })

  let video = training.video = document.createElement('video');
  video.srcObject = stream;

  let app = training.app = new PIXI.Application({ width, height, backgroundColor: 0x000000 })
  training.canvas = app.view;
  training.renderer = app.renderer;
  training.extract = new PIXI.Extract(app.renderer);
  document.body.append(app.view);
  app.view.className = 'train'

  let texture = PIXI.Texture.from(video)
  let sprite = new PIXI.Sprite(texture);
  sprite.anchor.set(0.5);
  sprite.position.set(width/2,height/2)
  sprite.scale.x = -1;
  app.stage.addChild(sprite);

  let modeStatus = training.modeStatus = new PIXI.Text('data', style);
  modeStatus.anchor.set(0, 1);
  modeStatus.position.set(5, height-5);
  app.stage.addChild(modeStatus);

  let modeInfo = training.modeInfo = new PIXI.Text(`mode info`, style)
  modeInfo.anchor.set(0,1);
  modeInfo.position.set(5, height - 30);
  app.stage.addChild(modeInfo);

  let shortcut = new PIXI.Text('', {...style, align: 'right'});
  shortcut.anchor.set(1, 0)
  shortcut.position.set(width - 5, 5);
  shortcut.text =
    `[f1] collect mode\n` + 
    `[f2] examine mode\n` +
    `[f3] train mode\n` +
    '[f4] evaluate mode\n' +
    `[tab] cycle between modes\n` +
    `[f5] reload app\n` + 
    `[f10] toggle facemesh points diagram`;
  
  app.stage.addChild(shortcut);

  let faceL = 1500;

  let faceText = document.createElement('canvas');
  let faceContext = faceText.getContext('2d');
  faceText.width = faceL
  faceText.height = faceL;
  faceText.style.width = `${faceL}px`;
  faceText.style.height = `${faceL}px`;

  let face;
  
  inputs('f10', '*', () => {


    let {results} = training;

    if (!results) return;

    let {faceLandmarks} = results;

    if (!faceLandmarks) return;

    if (!face) {

      faceContext.beginPath();
      faceContext.rect(0,0,faceL, faceL);
      faceContext.fillStyle = '#ffcccc';
      faceContext.fill();

      faceContext.fillStyle = '#000000';
      faceContext.textBaseline = 'middle';
      faceContext.align = 'center';

      let points = faceLandmarks.map(p => {
        return {
          x: 1-p.x,
          y: p.y * 9 / 16
        }
      })

      let xs = points.map(p => p.x)
      let ys = points.map(p => p.y)
      let xMax = Math.max(...xs);
      let xMin = Math.min(...xs);
      let yMax = Math.max(...ys);
      let yMin = Math.min(...ys);
      let dx = xMax - xMin;
      let dy = yMax - yMin;

      points = points.map(p => {

        let {x,y} = p;
        
        if (dx > dy) {
          x = (x - xMin) / dx
          y = (y - yMin) / dx + (1-dy/dx)/2
        } else {
          x = (x - xMin) / dy + (1-dx/dy)/2
          y = (y - yMin) / dy
        }

        x = 25 + x * (faceL-50)
        y = 25 + y * (faceL-50);

        return {x,y}

      });

  
      points.forEach((p,i) => {

        let {x,y} = p;
        let text = i.toString();
        faceContext.fillText(text, x, y)
  
      })

      face = new Image();
      let src = faceText.toDataURL();
      face.src = src;
      document.body.appendChild(face);

    } else {

        document.body.removeChild(face);
        face = void 0;

    }


  })


  let graphics = training.graphics = new PIXI.Graphics();
  app.stage.addChild(graphics);


  let resize = () => {
    let canvas = document.querySelector('canvas');
    let main = document.querySelector('main');
    let width = window.innerWidth;
    let height = window.innerHeight;
    if (width / height > 16 / 9 ) {
        width = height / 9 * 16;
    } else {
        height = width / 16 * 9;
    }
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';

    if (main) {

      main.style.top = 'unset';
      main.style.left = 'unset';
      main.style.width = width + 'px';
      main.style.height = (height - 35) + 'px';

      let mainContent = document.querySelectorAll('main > *');
      mainContent.forEach(child => child.style.width = width * 0.75 + 'px')

    }
  }

  window.onresize = resize;

  resize();

    // load saved gestures
  for (let i = 0; i < config.gestures.length; i++) {

    let name = config.gestures[i];
    if (name == 'other') continue;
    gestures[name] = {
      key: keys[i],
      data: [],
    }

    mongo.find({gesture: name})

    let findeds = await mongo.find({gesture: name}).toArray();
    findeds.forEach(f => {
      f.remove = training.remove;
    })

    gestures[name].data = findeds;

  }

  let switchMode = (mode) => {
    
    training.mode = mode;
    document.title = `TensorFlow ${mode.capitalized()} Mode`
    modeInfo.text = '';
    modeStatus.text = '';
    inputs.scope = mode;

    training[mode]();
    
  }

  inputs('tab', '*', () => {
    let currentMode = training.mode;
    switch(currentMode) {
      case 'collect':  switchMode('examine'); break;
      case 'examine':  switchMode('train'); break;
      case 'train':    switchMode('evaluate'); break;
      case 'evaluate': switchMode('collect'); break;
    }
  })
  inputs('f1', '*', () => switchMode('collect'))
  inputs('f2', '*', () => switchMode('examine'))
  inputs('f3', '*', () => switchMode('train'))
  inputs('f4', '*', () => switchMode('evaluate'))
  

  inputs('f5', '*', () => ipcRenderer.invoke('reloadTraining'))

  switchMode(mode);

  let g = new PIXI.Graphics();
  app.stage.addChild(g);

  training.test = (w, h, getCurveness) => {

    getCurveness ??= (v) => {
      return Math.log10(v+1);
    }

    g.clear();

    let n = 100;
    let step = w/n;

    let xs = Array(n).fill(0);
    let ys = Array(n).fill(0);

    for (let name in gestures) {

      let data = gestures[name].data;
      

      data.forEach(data => {
        let landmarks = data.landmarks;
        let fingers = training.dataToFingerFeature(landmarks, true);
        fingers.forEach(finger => {

          let {xyNetChange, yzNetChange} = finger;
          let index = Math.floor(xyNetChange/step);
          let index2 = Math.floor(yzNetChange/step);
          
          xs[index]++;
          ys[index2]++;

          let xyCurveness = getCurveness(xyNetChange);
          let yzCurveness = getCurveness(yzNetChange);
          g.beginFill(0xff0000)
          g.drawCircle(xyNetChange/w * width, (1-xyCurveness/h) * height, 1);
          g.beginFill(0x0000ff)
          g.drawCircle(yzNetChange/w * width, (1-yzCurveness/h) * height, 1);
          g.endFill();

        })
      })
    }

    let xMax = Math.max(...xs);
    
    for (let i = 0; i < n; i++) {

      let value = xs[i];
      let x = i * width/n;
      let h = value / xMax * height * 0.75;
      let w = width/n;
      let y = height - h;

      g.beginFill(0xff0000);
      g.drawRect(x, y, w, h);
      g.endFill();

    }

    console.log(xs);

  }

}
training.loadModel = async function() {

  let {holistic} = training
  if (holistic) return holistic;

  holistic = training.holistic = new Holistic({locateFile: (file) => {
    return path.join(__dirname, `../node_modules/@mediapipe/holistic/${file}`);
  }})

  holistic.onResults((results) => {
    training.sending = false;
    training.dt = performance.now() - training.i;
    delete training.i;
    training.results = results;
  })

  await holistic.initialize();


  return holistic;

}
training.remove = async function() {
    
    let {gestures, mongoClient, mongo, modeStatus} = training;
    let {_id} = this;
    let name = this.gesture;

    mongoClient.connect();

    let arr = gestures[name].data;

    let i = arr.findIndex(i => i._id == _id)
    arr.splice(i, 1);

    await mongo.deleteOne({_id})

    modeStatus.text = `gesture '${name}' id ${_id.toString()} removed`
    
}
training.saveGestures = async function() {

  let {gestures, mongoClient, mongo, modeStatus} = training;

  mongoClient.connect();

  let count = 0;

  for(let name in gestures) {

    let data = gestures[name].data;
    mongoClient.connect();

    for (let i = 0; i < data.length; i++) {

      let {notSaved, gesture, handedness, landmarks} = data[i]

      if (notSaved) {
        count++;
        
        let saved = await mongo.insertOne({gesture, handedness, landmarks})
        let _id = saved.insertedId;
        let id = _id.toString();
        data[i]._id = _id;
        modeStatus.text = `gesture '${gesture}' id ${id} saved, currently ${count} gestures saved`
        delete data[i].notSaved
      }

    }

  }

  let {dataCount} = training;
  modeStatus.text = `${count} gestures saved, ${dataCount} gestures in database`

}
training.drawResults = () => {


  let {results, graphics, width, height} = training;

  if (!results) return;

  graphics.clear();
  let {faceLandmarks, poseLandmarks, leftHandLandmarks, rightHandLandmarks} = results;

  let landmarks = [
    [faceLandmarks, 0xff0000, 1],
    [poseLandmarks, 0x00ff00, 4],
    [leftHandLandmarks, 0x0000ff, 3],
    [rightHandLandmarks, 0x00ffff, 3],
  ];
  landmarks.forEach(info => {
    let landmarks = info[0] || [];
    let color = info[1];
    let radius = info[2];
    graphics.beginFill(color);
    landmarks.forEach((p,i,arr) => {
      if (arr.length == 33) {

        switch(i) {
          case 2: color = 0xff0000; break;
          case 5: color = 0x0000ff; break;
          default: color = info[1];
        }
        graphics.beginFill(color);
      }
      graphics.drawCircle((1-p.x) * width, p.y * height, radius);
    })
    graphics.endFill();
  })

}
training.dataToFeature = (data) => {

  let {landmarks, handedness} = data;

  let hand = handedness == 'left' ? 1 : 0
  let curveness = training.dataToFingerFeature(landmarks).flat();
  
  let xs = landmarks.map(p => p[0])
  let ys = landmarks.map(p => p[1])
  let zs = landmarks.map(p => p[2])
  
  let xMax = Math.max(...xs);
  let xMin = Math.min(...xs);
  let yMax = Math.max(...ys);
  let yMin = Math.min(...ys);
  let zMax = Math.max(...zs);
  let zMin = Math.min(...zs);

  // normalize
  landmarks = landmarks.map(p => {

    let [x,y,z] = p;
    x = (x - xMin) / (xMax - xMin);
    y = (y - yMin) / (yMax - yMin);
    z = (z - zMin) / (zMax - zMin);
    return [x,y,z]

  });

  let points = landmarks.flat();

  return [hand, ...curveness, ...points];

  // hand > 1
  // fingers > 5 x 7
  // points > 21 x 3

  // total 99
   
}
training.dataToFingerFeature = (landmarks, returnAsObject) => {

  let {PI, PI2, curveness} = training;

  let vectors = landmarks.map(p => new Phaser.Math.Vector3(p[0], p[1], p[2]));

  let max = vectors.reduce((a,b) => a.clone().max(b))
  let min = vectors.reduce((a,b) => a.clone().min(b))
  let handSize = max.distanceSq(min);

  // let base = points[0];
  let fingers = [1,5,9,13,17].map(n => {
      
      let finger = vectors.slice(n,n+4);
      let joints = finger;
      let j1 = joints[0];     // base
      let j2 = joints[1];
      let j3 = joints[2];
      let j4 = joints[3];     // tip

      let max = joints.reduce((a,b) => a.clone().max(b))
      let min = joints.reduce((a,b) => a.clone().min(b))
      let fingerSize = max.distanceSq(min);
      let fingerSize_handSize_ratio = fingerSize / handSize;

      let Angle = Phaser.Math.Angle.Between;
      
      let xy12 = Angle(j1.x, j1.y, j2.x, j2.y)
      let yz12 = Angle(j1.y, j1.z, j2.y, j2.z)
      let xy23 = Angle(j2.x, j2.y, j3.x, j3.y)
      let yz23 = Angle(j2.y, j2.z, j3.y, j3.z)
      let xy34 = Angle(j3.x, j3.y, j4.x, j4.y)
      let yz34 = Angle(j3.y, j3.z, j4.y, j4.z)

      let xy_12_23_change = (xy23 - xy12); if (Math.abs(xy_12_23_change) > PI) xy_12_23_change -= Math.sign(xy_12_23_change) * PI2 
      let xy_23_34_change = (xy34 - xy23); if (Math.abs(xy_23_34_change) > PI) xy_23_34_change -= Math.sign(xy_23_34_change) * PI2
      let yz_12_23_change = (yz23 - yz12); if (Math.abs(yz_12_23_change) > PI) yz_12_23_change -= Math.sign(yz_12_23_change) * PI2
      let yz_23_34_change = (yz34 - yz23); if (Math.abs(yz_23_34_change) > PI) yz_23_34_change -= Math.sign(yz_23_34_change) * PI2

      let xyNetChange = Math.abs(xy_23_34_change + xy_12_23_change)
      let yzNetChange = Math.abs(yz_23_34_change + yz_12_23_change)

      let xyCurveness = curveness(xyNetChange)
      let yzCurveness = curveness(yzNetChange)

      // normalize net change
      xyNetChange /= PI2;
      yzNetChange /= PI2;

      if (returnAsObject) return {
        xy12,
        xy23,
        xy34,
        xy_12_23_change,
        xy_23_34_change,
        xyNetChange,
        yz12,
        yz23,
        yz34,
        yz_12_23_change,
        yz_23_34_change,
        yzNetChange,
        xyCurveness,
        yzCurveness,
      }

      return [
        fingerSize_handSize_ratio,
        xy12,
        xy23,
        xy34,
        yz12,
        yz23,
        yz34,
        xyNetChange,
        yzNetChange
      ]

  })

  return fingers;

}
training.curveness = (netAngleChange) => {

      // normalized net angle change to curveness between 0 to 1

      // each angleChange <= PI, angleNetChange <= 2PI

      // 0.5 half curve: ~45 degree
      // 1.0 full curve: ~160 degree

      //       angle <  45, ease to 0.5       :    curveness = (0.5 / π/4) * angle
      //  45 < angle < 160, linear 0.5 to 1   :    curveness = 0.305 + 0.249(angle)
      // 160 < angle                          :    curveness = 1;

  let {QuarterPI} = training;

  netAngleChange = Math.abs(netAngleChange);
        
  if (netAngleChange < QuarterPI) return 0.915 * netAngleChange ** 2.5
  
  let curveness = 0.305 + 0.249 * netAngleChange;
  if (curveness > 1) curveness = 1;

  return curveness;

}



training.collect = async function() {

    let {app, video, loadModel, modeInfo, gestures, saveGestures, drawResults, mongoClient, mongo, remove} = training;

    if (training.collect.init) return;
    training.collect.init = true;

    inputs('enter', 'collect', () => saveGestures() )

    let holistic = await loadModel();

    let names = Object.keys(gestures);

    app.ticker.add( async dt => {

        if (training.mode != 'collect') return;

        modeInfo.text = '';
        
        names.forEach((name, i) => {
          let gesture = gestures[name];
          let {key, data} = gesture;
          modeInfo.text += `[${key}] ${name}: ${data.length}`.padEnd(17, ' ')
          let ending = i % 2 == 0 ? ` | ` : '\n';
          if (i + 1 == names.length) ending = '\n'
          modeInfo.text += ending;
        })
        modeInfo.text += '[enter] save gestures'
        
        if (inputs.keys.control) {
          for (let name in gestures) {
            let {key} = gestures[name];
            if (inputs.keys[key]) gestures[name].data = [];
          }
        }

        let {sending, results} = training;

        if (!sending) {
          training.sending = true;
          holistic.send({image: video});
        }

        drawResults();
        
        if (results) {

          let {leftHandLandmarks, rightHandLandmarks} = results;
           
          for (let name in gestures) {

            let gesture = gestures[name];
            let {key} = gesture;
  
            if (!inputs.keys[key]) continue;
            if (inputs.keys.control) continue;
            if (!leftHandLandmarks && !rightHandLandmarks) continue;

            if (leftHandLandmarks) {
              
              gesture.data.push({
                notSaved: true,
                remove,
                gesture: name,
                handedness: 'left',
                landmarks: leftHandLandmarks.map(p => [1-p.x, p.y, p.z])
              })

            }

            if (rightHandLandmarks) {

              gesture.data.push({
                notSaved: true,
                remove,
                gesture: name,
                handedness: 'right',
                landmarks: rightHandLandmarks.map(p => [1-p.x, p.y, p.z])
              })

            }

          }

          training.results = null;

        }
          
    })

}
training.examine = async function() {
  
  if (training.examine.init) return;
  training.examine.init = true;

  let {gestures, app, mongoClient, mongo} = training;
  let width = 100;
  let height = 100;
  let nav = document.createElement('nav');
  let main = document.createElement('main');
  let section = document.createElement('section');
  let canvas = document.createElement('canvas');
  let context = canvas.getContext('2d');
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = width+'px';
  canvas.style.height = height+'px';
  canvas.style.position = 'default';

  for (let name in gestures) {

    let a = document.createElement('a');
    a.innerText = `${name} (${gestures[name].data.length})`;

    // clear canvas > draw line > draw points > add images > add button
    a.onclick = () => {

      section.innerHTML = '';

      let as = document.querySelectorAll('nav > a');
      as.forEach(each => each.style.fontWeight = a == each ? 'bold' : 'normal')
      
      let data = gestures[name].data;

      let count = data.length;

      data.forEach((eachData, i) => {

        let {handedness, landmarks} = eachData;

        // clear
        context.beginPath();
        context.rect(0,0,width, height);
        context.fillStyle = '#ffcccc';
        context.fill();

        // pre processed points
        let points = landmarks.map(p => {
          return {
            x: p[0],
            y: p[1] * 9 / 16
          }
        })

        let xs = points.map(p => p.x)
        let ys = points.map(p => p.y)
        let xMax = Math.max(...xs);
        let xMin = Math.min(...xs);
        let yMax = Math.max(...ys);
        let yMin = Math.min(...ys);
        let dx = xMax - xMin;
        let dy = yMax - yMin;
  
        points = points.map(p => {
  
          let {x,y} = p;
          
          if (dx > dy) {
            x = (x - xMin) / dx
            y = (y - yMin) / dx + (1-dy/dx)/2
          } else {
            x = (x - xMin) / dy + (1-dx/dy)/2
            y = (y - yMin) / dy
          }

          x = 5 + x * (width-10)
          y = 5 + y * (height-10);

          return {x,y}
  
        });

        // draw lines
        [
          [0,1,2,3,4],
          [0,17,18,19,20],
          [0,5,6,7,8],
          [9,10,11,12],
          [13,14,15,16],
          [5,9,13,17]
        ].forEach((line,k,arr) => {

          context.beginPath();
          
          line.forEach((i,j) => {

            let {x,y} = points[i];
            if (j === 0) {
              context.moveTo(x,y)
            } else {
              context.lineTo(x,y)
            }

          })

          context.lineWidth = k == 0 ? 5 : 2;
          let gradient = context.createLinearGradient(0, 0, 100, 100);
          gradient.addColorStop(0, '#ffffff');
          gradient.addColorStop(1, '#000000');

          context.strokeStyle = (k+1 == arr.length) ? '#000000' : gradient;
          context.stroke();

        })

        // draw points
        points.forEach(p => {
          let {x,y} = p;
          context.beginPath();
          context.arc(x, y, 2, 0, Math.PI * 2);
          context.fillStyle = handedness == 'left' ? '#ff0000' : '#0000ff';
          context.fill();
        })

        context.textBaseline = 'top'
        if (handedness == 'left') {
          context.textAlign = 'left'
          context.fillText('L', 5, 5)
        } else if (handedness == 'right') {
          context.textAlign = 'right'
          context.fillText('R', width-5, 5)
        }
        

        // add images
        let image = new Image();
        image.src = canvas.toDataURL();
        image.onclick = () => {
          count--
          a.innerText = `${name} (${count})`;
          image.parentNode.removeChild(image);
          eachData.remove();
        }
        
        section.appendChild(image);

      })

      let button = document.createElement('button');
      button.innerHTML = `clear ${name}`
      button.onclick = async () => {
        gestures[name].data = [];
        mongoClient.connect();
        await mongo.deleteMany({gesture: name})
        section.innerHTML = '';
        a.innerText = name;
      }
      section.appendChild(button);

      section.scrollTo(0,0)

    }

    nav.appendChild(a);

  }

  main.appendChild(nav);
  main.appendChild(section);
  document.body.appendChild(main);

  let a = document.querySelectorAll('nav > a');

  window.onresize();

  app.ticker.add(() => {

    main.style.display = (training.mode == 'examine') ? 'flex' : 'none';

    a.forEach((a) => {
      let name = a.innerHTML.replace(/ \(\d+\)$/,'')
      let n = 0;
      gestures[name].data.forEach(d => {
        if (!d.toDelete) n++
      })
      let text = `${name} (${n})`
      if (text != a.innerHTML) a.innerHTML = text;
    })
    

  })

}
training.train = async function() {

  let {modeInfo, modeStatus, gestures, dataCount, config, app} = training;
  let {batchSize, shape, other, activation, units, epochs, optimizer, loss, finalActivation, validationSplit, trainLoop} = config;

  modeInfo.text = `[space] start training with ${dataCount} of ${config.gestures.length} type gestures and save model.`

  let finalData = [];

  let names = config.gestures;

  for (let name in gestures) {

    let i = names.indexOf(name);

    let label = Array(names.length).fill(0);
    label[i] = 1;

    let data = [...gestures[name].data]

    tf.util.shuffle(data);

    usedData = 0;

    data.forEach((data, i) => {

      if (usedData++ >= batchSize) return;
      let feature = training.dataToFeature(data);
    
      finalData.push({feature, label})

    })

  }

  if (other) {

    let average = Math.round(training.dataCount / names.length);
    if (average < 100) average = 100;
    if (average > batchSize) average = batchSize;
  
    // generate false data for "other" category
    for (let i = 0; i < average; i++) {
      
      let label = Array(names.length).fill(0);
      label[label.length-1] = 1;
      let feature = Array(shape[0]).fill(0).map(() => Math.random())
  
      finalData.push({feature, label})
  
    }

  }

  finalData = tf.tidy(() => {

    tf.util.shuffle(finalData);

    let features = [];
    let labels = [];
    
    finalData.forEach(data => {
        features.push(data.feature);
        labels.push(data.label);
    })

    let featureTensor = tf.tensor2d(features)
    let labelTensor = tf.tensor2d(labels);

    return {
        features: featureTensor,
        labels: labelTensor,
    }

  })

  // setting

  

  let model = training.gestureModel = tf.sequential();
  for (let i = 0; i < units.length; i++) {
    let config = {}
    config.units = units[i];
    config.activation = activation;
    if (i == 0) config.batchInputShape = finalData.features.shape
    model.add(tf.layers.dense(config))
  }

  model.add(tf.layers.dense({units: names.length, activation: finalActivation}));

  // model.summary();
  
  model.compile({
    optimizer,
    loss,
    validationSplit,
    metrics: ['accuracy']
  });

  let isTraining = false;

  inputs.once('space', 'train', async () => {

    if (isTraining) return;
    isTraining = true;

    modeStatus.text = '';

    for (let count = 0; count < trainLoop; count++) {

      modeStatus.text += `training ${count+1}/${trainLoop}: epoch 1/${epochs}`

      let history = await model.fit(finalData.features, finalData.labels, {
          epochs,
          shuffle: true,
          callbacks: {
            onEpochEnd: (epoch, logs) => {
              let {acc, loss} = logs;
              modeStatus.text = `training ${count+1}/${trainLoop}: epoch ${epoch+1}/${epochs}, acc=${acc.toPrecision(3)}, loss=${loss.toPrecision(3)}`
              if (acc > 0.98) tf.callbacks.earlyStopping();
            },
          }     
      })
  
      let file = path.resolve(__dirname + './../model').replace(/^[A-Z]:\\/,'')
      await model.save(`file:///${file}`);

      let acc = history.history.acc.lastChild.toFixed(3).last(3);
      
      let jsonPath = path.resolve(__dirname, 'model.json');
      let weightsPath = path.resolve(__dirname, 'weights.bin');

      let json = require(jsonPath);
      let now = new Date();
      let d = [now.getMonth()+1,now.getDate()].map(n=>n.toString().padStart(2,'0')).join('')
      let t = [now.getHours(),now.getMinutes(),now.getSeconds()].map(n=>n.toString().padStart(2,'0')).join('')
      json.weightsManifest[0].paths = [`weights_${d}_${t}.bin`]
      json.labels = names;
      fs.writeFileSync(jsonPath, JSON.stringify(json));

      let jsonNewPath = `model_${d}_${t}_acc${acc}.json`;
      let weightsNewPath = `weights_${d}_${t}.bin`

      fs.renameSync(jsonPath, path.resolve(__dirname, jsonNewPath));
      fs.renameSync(weightsPath, path.resolve(__dirname, weightsNewPath));
      
      modeStatus.text += `, '${jsonNewPath}' & '${weightsNewPath}' saved @ model.  `;

    }

    isTraining = false;

  })

  if (training.train.init) return;
  training.train.init = true;

  app.ticker.add(() => {
    let {graphics, mode} = training;
    if (mode == 'train') graphics.clear();
  })

}
training.evaluate = async function() {

  let {loadModel, app, evaluate, modeInfo, modeStatus, video, drawResults, config, dataToFeature, dataToFingerFeature} = training;
  let {shape} = config;

  let models = fs.readdirSync('model')
  let modelPath = models.findLast(p => p.match(/^model_.*\.json$/));

  let matched = modelPath.match(/(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)_acc(\d\d)(\d)/)
  let [full,month,date,hour,minute,second,accP,accD] = matched;
  let acc = `${accP}.${accD}%`

  modeStatus.text = `model version: ${month}-${date} ${hour}:${minute}, accuracy: ${acc}`

  if (evaluate.init) return;
  evaluate.init = true;

  await loadModel();

  training.gestureModel = await tf.loadLayersModel(`../model/${modelPath}`)
  let names = config.gestures;

  app.ticker.add(async () => {  

    if (training.mode != 'evaluate') return;

    let {holistic, gestureModel} = training;

    if (!holistic || !gestureModel) return;

    let {sending, results} = training;

    if (!sending) {
      training.sending = true;
      training.i = performance.now();
      holistic.send({image: video})
    }
    
    if (!results) {
      let text = '';
      names.forEach((name, i) => {

        text += `${name.padStart(7, ' ')}: 0`.padEnd(15, ' ')
        text += i % 2 ? '| ' : '\n'

      })
      modeInfo.text = text;
      return;
    }

    drawResults();

    if (results) {

      let {leftHandLandmarks, rightHandLandmarks} = results;

      let leftLabel;
      let rightLabel;
      let i = performance.now();

      let text = '';

      if (leftHandLandmarks) {

        let feature = dataToFeature({handedness: 'left', landmarks: leftHandLandmarks.map(p => [1-p.x,p.y,p.z])})
    
        let featureTensor = tf.tensor([feature], [1, ...shape])
        let labelTensor = await gestureModel.predict(featureTensor);
        leftLabel = labelTensor.dataSync();

        featureTensor.dispose();
        labelTensor.dispose();

      }
      if (rightHandLandmarks) {

        let landmarks = rightHandLandmarks.map(p => [1-p.x, p.y, p.z])

        let feature = dataToFeature({handedness: 'right', landmarks})
        let fingers = dataToFingerFeature(landmarks, true)

        // let vectors = landmarks.map(p => new Phaser.Math.Vector3(p[0], p[1], p[2]));

        // let fingers = [1,5,9,13,17].map((n, i) => {
      
        //   let finger = vectors.slice(n,n+4);
        //   let joints = finger;
        //   let j1 = joints[0];     // base
        //   let j2 = joints[1];
        //   let j3 = joints[2];
        //   let j4 = joints[3];     // tip
    
        //   let max = joints.reduce((a,b) => a.clone().max(b))
        //   let min = joints.reduce((a,b) => a.clone().min(b))
    
        //   let Angle = Phaser.Math.Angle.Between;
        //   let {Normalize} = Phaser.Math.Angle
        //   let PI2 = Math.PI * 2;
        //   let PI = Math.PI;
    
        //   let xy12 = Angle(j1.x, j1.y, j2.x, j2.y)
        //   let yz12 = Angle(j1.y, j1.z, j2.y, j2.z)
        //   let xy23 = Angle(j2.x, j2.y, j3.x, j3.y)
        //   let yz23 = Angle(j2.y, j2.z, j3.y, j3.z)
        //   let xy34 = Angle(j3.x, j3.y, j4.x, j4.y)
        //   let yz34 = Angle(j3.y, j3.z, j4.y, j4.z)
    
        //   let xy_12_23_change = (xy23 - xy12); if (Math.abs(xy_12_23_change) > PI) xy_12_23_change -= Math.sign(xy_12_23_change) * PI 
        //   let xy_23_34_change = (xy34 - xy23); if (Math.abs(xy_23_34_change) > PI) xy_23_34_change -= Math.sign(xy_23_34_change) * PI
        //   let yz_12_23_change = (yz23 - yz12); if (Math.abs(yz_12_23_change) > PI) yz_12_23_change -= Math.sign(yz_12_23_change) * PI
        //   let yz_23_34_change = (yz34 - yz23); if (Math.abs(yz_23_34_change) > PI) yz_23_34_change -= Math.sign(yz_23_34_change) * PI
    
        //   let xyNetChange = Math.abs(xy_23_34_change + xy_12_23_change);
        //   let yzNetChange = Math.abs(yz_23_34_change + yz_12_23_change);
    
        //   let xyCurveness = xyNetChange / PI; if (xyCurveness > 1) xyCurveness = 1;
        //   let yzCurveness = yzNetChange / PI; if (yzCurveness > 1) yzCurveness = 1;

        //   return {
        //     xy12,
        //     xy23,
        //     xy34,
        //     xy_12_23_change,
        //     xy_23_34_change,
        //     xyNetChange,
        //     yz12,
        //     yz23,
        //     yz34,
        //     yz_12_23_change,
        //     yz_23_34_change,
        //     yzNetChange,
        //     xyCurveness,
        //     yzCurveness,
        //   }
    
        // })

        // fingerSize_handSize_ratio,
        // xy12,
        // xy23,
        // xy34,
        // yz12,
        // yz23,
        // yz34,
        // xyCurveness,
        // yzCurveness

        let xy12 = fingers.map(f => f.xy12);
        let xy23 = fingers.map(f => f.xy23);
        let xy34 = fingers.map(f => f.xy34);
        let xy_12_23_change = fingers.map(f => f.xy_12_23_change);
        let xy_23_34_change = fingers.map(f => f.xy_23_34_change);
        let xyNetChange = fingers.map(f => f.xyNetChange);
        let yz12 = fingers.map(f => f.yz12);
        let yz23 = fingers.map(f => f.yz23);
        let yz34 = fingers.map(f => f.yz34);
        let yz_12_23_change = fingers.map(f => f.yz_12_23_change);
        let yz_23_34_change = fingers.map(f => f.yz_23_34_change);
        let yzNetChange = fingers.map(f => f.yzNetChange);
        let xyCurveness = fingers.map(f => f.xyCurveness);
        let yzCurveness = fingers.map(f => f.yzCurveness);

        

        let infos = {
          xy12,
          xy23,
          xy34,
          yz12,
          yz23,
          yz34,
          xy_12_23_change,
          xy_23_34_change,
          yz_12_23_change,
          yz_23_34_change,
          xyNetChange,
          yzNetChange,
          xyCurveness,
          yzCurveness
        }

        text += ' '.repeat(17) + ['thumb', 'index', 'middle', 'ring', 'pinky'].map(i=>i.padStart(8, ' ')).join('|') + '\n'
        for (let key in infos) {
          let info = infos[key];
          if (key == 'xyCurveness' && info[1] > 1) {
            let xyNetChange = infos.xyNetChange[1];
            let xyCurveness = infos.xyCurveness[1];
            console.log({fingers, xyNetChange, xyCurveness});
          }
          if (!key.match('Change')) {
            text += `${key.padStart(16, ' ')}:` + info.map(i=>i.toFixed(2).padStart(8, ' ')).join('|') + '\n'
          } else {
            text += `${key.padStart(16, ' ')}:` + info.map(i=>i.toFixed(2).padStart(8, ' ')).join('|') + '\n'
          }
          
        }
        
    
        let featureTensor = tf.tensor([feature], [1, ...shape])
        let labelTensor = await gestureModel.predict(featureTensor);
        rightLabel = labelTensor.dataSync();
    
        featureTensor.dispose();
        labelTensor.dispose();

      }

      let f = performance.now();
      let dt = (f - i);
      let dt2 = training.dt;

      text += `time: ${dt.toFixed(0)}ms\n`;
      text += `holistic: ${dt2.toFixed(0)}ms\n`;


      names.forEach((name, i) => {

        let line = `${name.padStart(7, ' ')}: `
        if (!leftLabel && !rightLabel) {line += '0';}
        if (leftLabel) {
          line += leftLabel[i].toFixed(2)
          if (rightLabel) line += ', ' + rightLabel[i].toFixed(2)
        } else if (rightLabel) {
          line += rightLabel[i].toFixed(2)
        }

        line = line.padEnd(20, ' ')
        line += i % 2 ? '|     ' : '\n'

        text += line;

      })
      modeInfo.text = text;


      training.results = null;

    }
    



  })

}

training.init();