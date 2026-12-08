import Phaser, {Scene, Game, WEBGL} from 'phaser'
import * as tf from '@tensorflow/tfjs'
import '@tensorflow/tfjs-backend-webgpu';
import  * as Vision from '@mediapipe/tasks-vision'

import './index.css';
import './reset.css';
import inputs from './inputs'

const keys = `\`1234567890qwertyuiop[]asdfghjkl;'\\zxcvbnm,./`;
const style = {
    fontFamily: 'Courier',
    fill: 'white',
    fontSize: 20,
    fontWeight: 'bold',
    stroke: 'black',
    strokeThickness: 2,
}

let stream: MediaStream;
let video: HTMLVideoElement;
let app: Phaser.Game;
let handLandmarker: Vision.HandLandmarker
let lastVideoTime = -1;
let lastCollect = -1;
let results: Vision.HandLandmarkerResult;
let evaluateModel: tf.LayersModel;
let evaluateModelLabels: Gesture[] = [];


type Gesture = 'zoom' |
               'aim' | 'shoot' | 'point' | 'tap' |
               'aim2' | 'shoot2' | 'point2' | 'tap2' |
               'point5' |

               'palm' | 'palmIn' | 'left' | 'right' | 'up' | 'down' |

               'swipe' |

               'fist' | 'fistIn' |

               'grab' |

               'preSnap' | 'snap' |

               'thumb' | 'victory' | 'okay' | 'four' | 'oath' | 'heart' |

               'six' |

               'other'

type Mode = 'examine' | 'train' | 'evaluate' | 'collect'   

type Config = {
    gestures: Gesture[]
    fulllist: Gesture[]
    whitelist: Gesture[]
    blacklist: Gesture[]
    other: boolean
    mode: Mode
    width: number;
    height: number;
    quickInit: boolean
    trainLoop: number
    batchSize: number
    activation: 'relu' | 'relu6'
    epochs: number
    shape: number[]
    units: number[]
    validationSplit: number
    optimizer: string
    loss: string
    finalActivation: 'softmax' | 'sigmoid'
}

const config: Config = {
    get gestures() {
      
        const {fulllist, whitelist, blacklist} = config;
        
        let list = [...fulllist];
  
        if (whitelist && whitelist.length) list = list.filter(g => whitelist.includes(g));
        if (blacklist && blacklist.length) list = list.filter(g => !blacklist.includes(g));
  
        return list;
  
      },
    fulllist: [
        
        'zoom',
        'aim', 'shoot', 'point', // 'tap',
        'aim2', 'shoot2', 'point2', // 'tap2',
        'point5',
        
        'left', 'right', 'up', 'down',
  
        'palm',
        // 'palmIn', 'swipe',
  
        'fist',
        // 'fistIn',
        
        'grab',
  
        'preSnap', 'snap', 
  
        'thumb', 'victory', 'okay', 'four', 'oath', 'heart', 

        'six',
  
      ],
    whitelist: [

      // 'thumb', 'victory', 'okay', 'fist', 'palm', 'oath',

    ],
    blacklist: [
    
    // 'aim', 'shoot', 'point', 'tap',
    // 'tap',
    // 'aim2', 'shoot2', 'tap2',
    'point5',

    // 'palm', 'in', 'plamin'
    'left', 'right', 'up', 'down',
    

    // 'fist', 'hold', 'fistIn',
    
    // 'grab', 'hover', 'hoverUp', 

    // 'preSnap',
    'snap', 

    // 'thumb', 'victory', 'okay', 'four', 'oath', 'heart', 'zoom', 

    ],
    other: true,
    mode: 'evaluate',
    width: 1280,
    height: 720,
    quickInit: true,
    trainLoop: 1,
    batchSize: 3000,
    activation: 'relu6',
    epochs: 200,
    // landmarks 21 * 3, fingers 9 * 5, hand 1
    shape: [1, 21 * 3 + 45 + 1 ],
    units: [21*3 + 45 + 1, 50, 25, 5],
    validationSplit: 0.1,
    // optimizer: 'adam',
    optimizer: 'adam',

    get loss() {
        const {gestures} = config;
        if (gestures.length == 2) return 'binaryCrossentropy'
        return 'categoricalCrossentropy'
      },
  
      // finalActivation: 'sigmoid', // each 0 to 1
      finalActivation: 'softmax', // sum to 1

}

type Gestures = {
    [key in Gesture]?: Array<{
        handedness: 'left' | 'right'
        score: number
        landmarks: [number, number, number][]
    }>
}

let gestures = {} as Gestures;

const countData = function() {

    const {batchSize, mode} = config;

    let count = 0;
    config.gestures.forEach(name => {
        const gesture = gestures[name];
        let length = gesture.length;
        if (mode == 'train' && batchSize && batchSize < length) length = batchSize;
        count += length;
    })
      
    return count;

}

const i = performance.now();
let dt = 0;

const landmarksToFeatures = (handedness:'left'|'right', score: number, landmarks:[number, number, number][]|{x: number, y: number, z: number}[]) => {

    landmarks = landmarks.map(p => {

        if (Array.isArray(p)) return p;
        return [1-p.x, p.y, p.z];

    }) as [number, number, number][]

    const xs = landmarks.map(p => p[0])
    const ys = landmarks.map(p => p[1])
    const zs = landmarks.map(p => p[2])
    
    const xMax = Math.max(...xs);
    const xMin = Math.min(...xs);
    const yMax = Math.max(...ys);
    const yMin = Math.min(...ys);
    const zMax = Math.max(...zs);
    const zMin = Math.min(...zs);

    const dx = xMax - xMin;
    const dy = yMax - yMin;
    const dz = zMax - zMin;
    
  // normalize
  landmarks = landmarks.map(p => {

    let [x,y,z] = p;
    x = (x - xMin) / dx;
    y = (y - yMin) / dy;
    z = (z - zMin) / dz;
    return [x,y,z]

  }) as [number, number, number][]

  const hand = handedness == 'left' ? 1 : 0;
  const handSize = 1.7320508075688772
  // handsize  = dx dy dz each normalize to 1 = sqrt(dx^2+dy^2+dz^2) = sqrt(1+1+1)

  let fingers = [1,5,9,13,17].map(n => {
      
    let finger = (landmarks as [number, number, number][]).slice(n,n+4);
    let joints = finger;
    let j1 = joints[0];     // base
    let j2 = joints[1];
    let j3 = joints[2];
    let j4 = joints[3];     // tip

    const xs = joints.map(p => p[0])
    const ys = joints.map(p => p[1])
    const zs = joints.map(p => p[2])
    
    const xMax = Math.max(...xs);
    const xMin = Math.min(...xs);
    const yMax = Math.max(...ys);
    const yMin = Math.min(...ys);
    const zMax = Math.max(...zs);
    const zMin = Math.min(...zs);

    const fingerSize = Math.sqrt((xMax - xMin) ** 2 + (yMax - yMin) ** 2 + (zMax - zMin) ** 2);
    let fingerSize_handSize_ratio = fingerSize / handSize;

    let {Between, Normalize} = Phaser.Math.Angle

    let xy12 = Between(j1[0], j1[1], j2[0], j2[1])
    let yz12 = Between(j1[1], j1[2], j2[1], j2[2])
    let xy23 = Between(j2[0], j2[1], j3[0], j3[1])
    let yz23 = Between(j2[1], j2[2], j3[1], j3[2])
    let xy34 = Between(j3[0], j3[1], j4[0], j4[1])
    let yz34 = Between(j3[1], j3[2], j4[1], j4[2])

    let xy_12_23_change = (xy23 - xy12); if (Math.abs(xy_12_23_change) > Math.PI) xy_12_23_change -= Math.sign(xy_12_23_change) * Math.PI * 2 
    let xy_23_34_change = (xy34 - xy23); if (Math.abs(xy_23_34_change) > Math.PI) xy_23_34_change -= Math.sign(xy_23_34_change) * Math.PI * 2
    let yz_12_23_change = (yz23 - yz12); if (Math.abs(yz_12_23_change) > Math.PI) yz_12_23_change -= Math.sign(yz_12_23_change) * Math.PI * 2
    let yz_23_34_change = (yz34 - yz23); if (Math.abs(yz_23_34_change) > Math.PI) yz_23_34_change -= Math.sign(yz_23_34_change) * Math.PI * 2    

    let xyNetChange = xy_23_34_change + xy_12_23_change
    let yzNetChange = yz_23_34_change + yz_12_23_change

    let xyCurveness = curveness(xyNetChange)
    let yzCurveness = curveness(yzNetChange)

    // xyNetChange /= Math.PI * 2;
    // yzNetChange /= Math.PI * 2;

    let PI2 = Math.PI * 2;

    xy12 = Normalize(xy12)/PI2
    xy23 = Normalize(xy23)/PI2
    xy34 = Normalize(xy34)/PI2
    yz12 = Normalize(yz12)/PI2
    yz23 = Normalize(yz23)/PI2
    yz34 = Normalize(yz34)/PI2

    
    return {

      
      xy12,
      xy23,
      xy34,
      // xy_12_23_change,
      // xy_23_34_change,
      // xyNetChange,
      yz12,
      yz23,
      yz34,
      // yz_12_23_change,
      // yz_23_34_change,
      // yzNetChange,
      xyCurveness,
      yzCurveness,
      fingerSize_handSize_ratio
    }

})

const fingersArray = fingers.map(f => {
  const {
    xy12,
    xy23,
    xy34,
    yz12,
    yz23,
    yz34,
    xyCurveness,
    yzCurveness,
    fingerSize_handSize_ratio
  } = f;
  return [
    xy12,
    xy23,
    xy34,
    yz12,
    yz23,
    yz34,
    xyCurveness,
    yzCurveness,
    fingerSize_handSize_ratio
  ]
})
  
let features = [hand, landmarks, fingersArray].flat(Infinity) as number[]

return features
  // landmarks - 21 * 3
  // fingers - 5 * 9
  // score 1
  // hand 1 
  // total - 110

}
const curveness = (netAngleChange: number) => {

      // normalized net angle change to curveness between 0 to 1

      // each angleChange <= PI, angleNetChange <= 2PI

      // 0.5 half curve: ~45 degree
      // 1.0 full curve: ~160 degree

      //       angle <  45, ease to 0.5       :    curveness = (0.5 / π/4) * angle
      //  45 < angle < 160, linear 0.5 to 1   :    curveness = 0.305 + 0.249(angle)
      // 160 < angle                          :    curveness = 1;

      const quarterPI = Math.PI / 4;

      netAngleChange = Math.abs(netAngleChange);
            
      if (netAngleChange < quarterPI) return 0.915 * netAngleChange ** 2.5
      
      let curveness = 0.305 + 0.249 * netAngleChange;
      if (curveness > 1) curveness = 1;
    
      return curveness;

}

const init = async function() {

    await tf.ready();

    gestures = await electronAPI.loadData() as Gestures;

    const {width, height} = config;

    stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width,
          height,
          facingMode: "user"
        }
    })

    video = document.createElement('video');
    video.srcObject = stream;
    video.onloadedmetadata = () => {
        video.play();
    }

    app = new Game({
        canvas: document.querySelector('canvas'),
        type: WEBGL,
        width: width,
        height: height,
        scene: [Scene1],
        backgroundColor: 0x000000,
    })

    document.body.append(app.canvas);

    // collect mode

    inputs('enter', 'collect', () => electronAPI.save(gestures) )

    // examine mode

    const cWidth = 100;
    const cHeight = 100;
    const nav = document.createElement('nav');
    const main = document.createElement('main');
    const section = document.createElement('section');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = cWidth;
    canvas.height = cHeight;
    canvas.style.width = cWidth+'px';
    canvas.style.height = cHeight+'px';
    canvas.style.position = 'default';
    main.classList.add('examine');
    main.style.visibility = 'hidden';

    config.gestures.forEach(name => {
        gestures[name] ??= [];
    })

    config.gestures.forEach((name: Gesture) => {
  
      const a = document.createElement('a');
      a.innerText = `${name} (${gestures[name].length})`;
  
      // clear canvas > draw line > draw points > add images > add button
      a.onclick = () => {
  
        section.innerHTML = '';
  
        const as = document.querySelectorAll('nav > a');

        as.forEach(each => (each as HTMLAnchorElement).style.fontWeight = a == each ? 'bold' : 'normal')
        
        const data = gestures[name];
  
        let count = data.length;
  
        data.forEach((eachData, i) => {
  
          const {handedness, landmarks} = eachData;
  
          // clear
          context.beginPath();
          context.rect(0,0,cWidth, cHeight);
          context.fillStyle = '#ffcccc';
          context.fill();
  
          // pre processed points
          let points = landmarks.map(p => {
            return {
              x: p[0],
              y: p[1] * 9 / 16
            }
          })
  
          const xs = points.map(p => p.x)
          const ys = points.map(p => p.y)
          const xMax = Math.max(...xs);
          const xMin = Math.min(...xs);
          const yMax = Math.max(...ys);
          const yMin = Math.min(...ys);
          const dx = xMax - xMin;
          const dy = yMax - yMin;
    
          points = points.map(p => {
    
            let {x,y} = p;
            
            if (dx > dy) {
              x = (x - xMin) / dx
              y = (y - yMin) / dx + (1-dy/dx)/2
            } else {
              x = (x - xMin) / dy + (1-dx/dy)/2
              y = (y - yMin) / dy
            }
  
            x = 5 + x * (cWidth-10)
            y = 5 + y * (cHeight-10);
  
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
  
              const {x,y} = points[i];
              if (j === 0) {
                context.moveTo(x,y)
              } else {
                context.lineTo(x,y)
              }
  
            })
  
            context.lineWidth = k == 0 ? 5 : 2;
            const gradient = context.createLinearGradient(0, 0, 100, 100);
            gradient.addColorStop(0, '#ffffff');
            gradient.addColorStop(1, '#000000');
  
            context.strokeStyle = (k+1 == arr.length) ? '#000000' : gradient;
            context.stroke();
  
          })
  
          // draw points
          points.forEach(p => {
            const {x,y} = p;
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
            context.fillText('R', cWidth-5, 5)
          }
          
  
          // add images
          const image = new Image();
          image.src = canvas.toDataURL();
          image.onclick = () => {
            count--
            a.innerText = `${name} (${count})`;
            image.parentNode.removeChild(image);
            const i = data.indexOf(eachData);
            data.splice(i, 1);
          }
          
          section.appendChild(image);
  
        })
  
        const button = new Image();

        context.fillStyle = '#ffcccc'
        context.fillRect(0, 0, cWidth, cHeight);
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillStyle = '#000000'
        context.font = '15px sans-serif'
        context.fillText(`clear`, cWidth/2, cHeight/2 - 10)
        context.fillText(name, cWidth/2, cHeight/2 + 10)
        button.src = canvas.toDataURL();

        button.onclick = async () => {
          gestures[name] = [];
          section.innerHTML = '';
          a.innerText = name;
        }
        section.appendChild(button);
  
        section.scrollTo(0,0)
  
      }
  
      nav.appendChild(a);

    })

    const save = document.createElement('a');
    save.innerText = 'save';
    save.onclick = () => electronAPI.save(gestures);
    nav.appendChild(save);
  
    main.appendChild(nav);
    main.appendChild(section);
    document.body.appendChild(main);

    //

    inputs('tab', '*', () => {
      const currentMode = config.mode;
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
    inputs('f5, alt+r', '*', () => electronAPI.reload())
    inputs('f11, alt+enter', '*', () => electronAPI.fullscreen())
    inputs('alt+d', '*', () => electronAPI.devTools())

}

let texture: Phaser.Textures.CanvasTexture;
let image: Phaser.GameObjects.Image;
let graphic: Phaser.GameObjects.Graphics;
const info: Record<string, Phaser.GameObjects.Text> = {};

type SwitchMode = {
    (mode: Mode): Promise<void>;
    train: () => void;
    evaluate: () => void;
}
const switchMode = <SwitchMode>(async (mode: Mode) => {

    config.mode = mode;
    const modeString = mode[0].toUpperCase() + mode.slice(1);
    document.title = `Gesture Recognition: ${modeString} Mode`;
    info.modeStatus.text = `Gesture Recognition: ${modeString} mode`;
    info.modeInfo.text = 'mode info';
    inputs.setScope(mode);

    switch (mode) {
        case 'collect':
        case 'evaluate':
            
            if (!handLandmarker) {

              let visionPath = await Vision.FilesetResolver.forVisionTasks(`vision`);

              handLandmarker = await Vision.HandLandmarker.createFromOptions(visionPath, {
                baseOptions: {
                  modelAssetPath: `vision/hand_landmarker.task`,
                  delegate: 'GPU'
                },
                runningMode: 'VIDEO',
                numHands: 2
              })

            }

    }

    switch (mode) {
        case 'train': switchMode.train(); break;
        case 'evaluate': switchMode.evaluate(); break;
    }

    const examine = document.querySelector('.examine') as HTMLElement;

    switch (mode) {
        default: examine.style.visibility = 'hidden'; break;
        case 'examine': examine.style.visibility = 'visible'; break;
    }

})
switchMode.train = async () => {

  // let {modeInfo, modeStatus, gestures, dataCount, config, app} = training;
  const {batchSize, shape, other, activation, units, epochs, optimizer, loss, finalActivation, validationSplit, trainLoop} = config;

  const count = countData();

  info.modeInfo.text = `[space] start training with ${count} of ${config.gestures.length} type gestures and save model.`

  const features = [] as Array<number[]>;
  const labels = [] as Array<number[]>;

  const names = config.gestures;

  names.forEach((name, i) => {
      
    const label = Array(names.length).fill(0) as number[];
    label[i] = 1;
    if (other) label.push(0);

    const data = gestures[name];
    tf.util.shuffle(data);

    const max = data.length < batchSize ? data.length : batchSize;

    
    for (let i = 0; i < max; i++) {
    
      const gesture = data[i];
      const {handedness, score, landmarks} = gesture;

      const feature = landmarksToFeatures(handedness, score, landmarks);

      features.push(feature);
      labels.push(label);

    }



  })

  if (other) {

    let average = Math.round(count / names.length);
    if (average < 100) average = 100;
    if (average > batchSize) average = batchSize;

    // generate false data for "other" category)
    for (let i = 0; i < average; i++) {
      
      const label = Array(names.length).fill(0) as number[];
      label.push(1);

      const feature = Array(shape[1]).fill(0).map(() => Math.random())

      // random handedness feature
      if (Math.random() > 0.5) feature[0] = 1;

      features.push(feature);
      labels.push(label);

    }

  }

  if (!features.length) {

    info.modeInfo.text = `no gestures data avaiable for training.`

    return;

  }

  tf.util.shuffleCombo(features, labels);

  const finalTensor = tf.tidy(() => {

    const featureTensor = tf.tensor2d(features)
    const labelTensor = tf.tensor2d(labels);

    return {
        features: featureTensor,
        labels: labelTensor,
    }

  })

  // setting
  const model = tf.sequential();
  for (let i = 0; i < units.length; i++) {
    const config = {} as {
      units: number
      activation: 'relu' | 'relu6'
      batchInputShape: number[]
    }
    config.units = units[i];
    config.activation = activation;
    if (i == 0) config.batchInputShape = shape
    model.add(tf.layers.dense(config))
  }

  model.add(tf.layers.dense({units: names.length+(other?1:0), activation: finalActivation}));

  model.compile({
    optimizer,
    loss,
  //   validationSplit,
    metrics: ['accuracy'],
  });

  inputs.unbind('*', 'train');

  const evaluate = async () => {

      let i = Math.floor(Math.random() * features.length);
      if (i == labels.length) i = i - 1;
      const feature = features[i];
      const label = labels[i];

      const featureTensor = tf.tensor2d([feature])
      
      const predictedLabel = await model.predict(featureTensor) as tf.Tensor1D;
      let [predicted] = predictedLabel.arraySync() as unknown as number[][]

      predicted = predicted.map(v => Math.round(v * 100)/100);

      let info = '';
      let ps: [string, number][] = [];

      for (let i = 0; i < names.length; i++) {
        let name = names[i];
        if (i+1 == names.length) name = 'other';
        let l = label[i];
        if (l == 1) info = name + ':    ' + info;
        let p = predicted[i];
        if (p > 0.05) ps.push([name, p]);
      }

      ps.sort((a,b) => b[1]-a[1])

      info += ps.map((p => `${p[0]} ${p[1]}`)).join(' | ')

      console.log(info);

      featureTensor.dispose();
      predictedLabel.dispose();
      
  }


  inputs('e', 'train', () => {
      evaluate();
  })



  model.summary()

  let isTraining = false;



  inputs('space', 'train', async () => {

    if (isTraining) return;
    isTraining = true;

    const {modeStatus} = info;

    modeStatus.text = '';

    for (let count = 0; count < trainLoop; count++) {

      modeStatus.text += `training ${count+1}/${trainLoop}: epoch 1/${epochs}`

      const history = await model.fit(finalTensor.features, finalTensor.labels, {
          epochs,
          shuffle: true,
          callbacks: {
            onEpochEnd: (epoch, logs) => {
              const {acc, loss} = logs;
              modeStatus.text = `training ${count+1}/${trainLoop}: epoch ${epoch+1}/${epochs}, acc=${acc.toPrecision(3)}, loss=${loss.toPrecision(3)}`
              // if (acc > 0.98) tf.callbacks.earlyStopping();
              if (acc > 0.98) model.stopTraining = true;
            },
          }     
      })
      
      // await model.save('localstorage://gestureRecognition', )
      await model.save('http://localhost:5000/upload')

      const acc = (history.history.acc as number[]).at(-1).toFixed(3).slice(-3);

      const now = new Date();
      const d = now.getFullYear().toString() + [now.getMonth()+1,now.getDate()].map(n=>n.toString().padStart(2,'0')).join('')
      const t = [now.getHours(),now.getMinutes(),now.getSeconds()].map(n=>n.toString().padStart(2,'0')).join('')
      
      const binFilename = `${d}_${t}_model_weights.bin`;
      const jsonFilename = `${d}_${t}_model_acc${acc}.json`
      const labels = [...names, 'other']

      await electronAPI.saveModel({binFilename, jsonFilename, labels})
      
      
      modeStatus.text += `\nmodel saved @ '${jsonFilename}' & '${binFilename}'`;

    }

    isTraining = false;

    

  })

}

switchMode.evaluate = async () => {

    const {modeStatus} = info;

    const modelDir = await electronAPI.readDir('public/model')
    const modelJSON = modelDir.findLast((v) => v.match(/^\d{8}_\d{6}_model_acc\d{3}\.json$/))

    evaluateModelLabels = await electronAPI.loadModelLabels() as Gesture[];
    evaluateModel = await tf.loadLayersModel(`model/${modelJSON}`)

    modeStatus.text += '';

}

type Update = {
    (): Promise<void>;
    draw: () => void;
    collect: () => void;
    examine: () => void;
    evaluate: () => Promise<void>;
}
const update = <Update>(async () => {

  const {width, mode} = config;

    if (video.readyState >= 2) {

      const ctx = texture.context;
        
        ctx.drawImage(video, -width, 0);
        texture.refresh();

    }

    // get results
    switch(mode) {
        case 'collect':
        case 'evaluate':

            if (video.readyState < 2) break;
            if (!handLandmarker) break;
            
            if (video.currentTime == lastVideoTime) break;

            results = handLandmarker.detectForVideo(video, performance.now());

    }

    switch (mode) {
        case 'collect': update.collect(); break;
        case 'examine': update.examine(); break;
        case 'evaluate': update.evaluate(); break;
    }

    update.draw();

})
update.collect = () => {

  const {modeInfo} = info;
    
    modeInfo.text = '';

    const names = config.gestures as Gesture[];
    
    names.forEach((name, i) => {
      const gesture = gestures[name];
      const key = keys[i];
      modeInfo.text += `[${key}] ${name}: ${gesture.length}`.padEnd(17, ' ')
      let ending = i % 2 == 0 ? ` | ` : '\n';
      if (i + 1 == names.length) ending = '\n'
      modeInfo.text += ending;
    })
    modeInfo.text += '[enter] save gestures\n'
    modeInfo.text += '[control + key] clear gestures'
    
    // clear gestures;
    if (inputs.keys.control) {
        names.forEach((name, i) => {
          const key = keys[i];
            if (inputs.keys[key]) gestures[name] = [];
        })
    }

    // only collect every 50ms;
    let now = performance.now();
    if (now - lastCollect < 50) return;
    lastCollect = now;

    names.forEach((name, i) => {

        const key = keys[i];
        if (!inputs.keys[key]) return;
        if (inputs.keys.control) return;

        const gesture = gestures[name];

        let length = results.handedness.length;

        for (let i = 0; i < length; i++) {
    
            let handedness = results.handedness[i][0].categoryName.toLowerCase() as 'left' | 'right';
            let score = results.handedness[i][0].score;
            let landmarks = results.landmarks[i].map(p => [1-p.x, p.y, p.z]) as [number, number, number][];
    
            gesture.push({
                handedness,
                score,
                landmarks
            })
    
        }

    })




}
update.examine = () => {

    const as = document.querySelectorAll('.examine > nav > a') as NodeListOf<HTMLAnchorElement>;

    as.forEach(a => {
        const gestureName = (a.text.match(/^(?!save)\w+/) || '').toString() as Gesture;
        if (!gestureName) return;
        const i = gestures[gestureName].length;
        a.text = `${gestureName} (${i})`
    })

}
update.evaluate = async () => {

  const names = config.gestures;

  let text = '';

  names.forEach((name, i) => {

    text += `${name.padStart(7, ' ')}: 0`.padEnd(15, ' ')
    text += i % 2 ? '\n' : '| '

  })

  if (config.other) text += '  other: 0';

  if (results?.landmarks?.length && evaluateModel) {

    text = '';

    for (let i = 0; i < results.landmarks.length; i++) {

      let handedness = results.handedness[i][0].categoryName.toLowerCase() as 'left' | 'right';
      let score = results.handedness[i][0].score;
      let landmarks = results.landmarks[i].map(p => [1-p.x, p.y, p.z]) as [number, number, number][];
  
      const feature = landmarksToFeatures(handedness, score, landmarks)
      const tensor = tf.tensor2d([feature]);
  
      const label = await evaluateModel.predict(tensor) as tf.Tensor1D
  
      const [data] = label.arraySync() as unknown as number[][];
  
      tensor.dispose();
      label.dispose();

      let labels: [Gesture, number][] = []

  
      for (let i = 0; i < data.length; i++) {
  
        let label = evaluateModelLabels[i];
        let posibility = data[i];



        if (posibility > 0.05) labels.push([label, posibility])
  
      }

      labels.sort((a, b) => b[1] - a[1])

      text += handedness.padStart(5, ' ') + '    '
      
      labels.forEach(([g, p]) => {

        let gText = g.padStart(8, ' ')
        let pText = (Math.round(p * 1000)/10 ).toString();
        pText = pText.replace(/\.0$/,'')
        pText = pText.padStart(4, ' ');

        if (pText == '   0') return;

        text += `${gText} ${pText}%`

      })

      text += '\n'
  
    }

  }

  info.modeInfo.text = text;
    
}
update.draw = () => {

    graphic.clear();

    if (!results) return;

    let length = results.handedness.length;

    const {width, height} = config;

    for (let i = 0; i < length; i++) {

        let handedness = results.handedness[i][0].categoryName.toLowerCase() as 'left' | 'right';
        let score = results.handedness[i][0].score;
        let landmarks = results.landmarks[i].map(p => [1-p.x, p.y, p.z]) as [number, number, number][];
        
        let color = handedness == 'right' ? 0xffcccc : 0xee5544
        graphic.lineStyle(3, color);
        graphic.fillStyle(color, score);

        landmarks.forEach((landmark, i) => {

            let [x, y] = landmark;
            x *= width;
            y *= height;
            
            graphic.fillCircle(x, y, 5);

        })

        
        graphic.beginPath();

        for (let i = 1; i + 4 <= landmarks.length; i=i+4) {
          
          let p0 = landmarks[0];
          let p1 = landmarks[i];
          let p2 = landmarks[i+1];
          let p3 = landmarks[i+2];
          let p4 = landmarks[i+3];

          if (i == 9 || i == 13) p0 = p1;

          graphic.moveTo(p0[0] * width, p0[1] * height);
          graphic.lineTo(p1[0] * width, p1[1] * height);
          graphic.lineTo(p2[0] * width, p2[1] * height);
          graphic.lineTo(p3[0] * width, p3[1] * height);
          graphic.lineTo(p4[0] * width, p4[1] * height);
          

        }

        let p5 = landmarks[5];
        let p9 = landmarks[9];
        let p13 = landmarks[13];
        let p17 = landmarks[17];

        graphic.moveTo(p5[0] * width, p5[1] * height);
        graphic.lineTo(p9[0] * width, p9[1] * height);
        graphic.lineTo(p13[0] * width, p13[1] * height);
        graphic.lineTo(p17[0] * width, p17[1] * height);
        graphic.strokePath();


    }

}


class Scene1 extends Scene {

    constructor() {
        super({key: 'game', active: true});
    }

    async create() {

        const {width, height, mode} = config;

        texture = this.textures.createCanvas('video', width, height);
        image = this.add.image(width/2, height/2, 'video');
        
        texture.context.scale(-1,1);

        info.modeStatus = this.add.text(0, height, 'mode status', style).setOrigin(0, 1).setPadding(5);
        info.modeInfo = this.add.text(0, height-50, 'mode info', style).setOrigin(0, 1).setPadding(5)
        info.shortcut = this.add.text(width, 0, '', {...style, align: 'right'}).setOrigin(1, 0).setPadding(5)
        info.shortcut.text = 
        `[f1] collect mode\n` + 
        `[f2] examine mode\n` +
        `[f3] train mode\n` +
        '[f4] evaluate mode\n' +
        `[tab] cycle between modes\n` +
        `[f5] reload app\n` + 
        `[f10] toggle facemesh points diagram`;

        info.fps = this.add.text(0, 0, 'fps', style).setOrigin(0, 0).setPadding(5);

        graphic = this.add.graphics()

        switchMode(mode);

    }

    async update() {

      let fps = this.game.loop.actualFps;

      info.fps.setText(`fps: ${fps.toFixed(2)}`)
      
      update();

    }

}

init();