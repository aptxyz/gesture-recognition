const path = require('path');
const fs = require('fs');
const { MongoClient, ObjectId } = require('mongodb');

// datas collected in 1280x720, both x and y fit into range of 0 ~ 1

let collection;

let connect = async () => {

    const url = 'mongodb://localhost:27017';
    const client = new MongoClient(url);
    const dbName = 'Hands';
    await client.connect();

    console.log('Connected successfully to server');
    const db = client.db('Hands');
    collection = db.collection('hands');
}

let dir = path.resolve(__dirname, 'gestures')
let filenames = fs.readdirSync(dir);
let names = filenames.map(n => n.replace('.json',''))

let save = async () => {

    let total = 0;

    for (let i = 0; i < names.length; i++) {

        let name = names[i];
        let gesturePath = path.resolve(__dirname, `gestures/${name}.json`);
        let gestures = require(gesturePath);

        let left = 0;
        let right = 0;
        let count = 0;

        for (let j = 0; j < gestures.length; j++) {

            let gesture = gestures[j];
            let {leftHandLandmarks, rightHandLandmarks} = gesture;

            if (leftHandLandmarks) {
                let doc = {
                    gesture: name,
                    handedness: 'left',
                    landmarks: leftHandLandmarks.map(p => [p.x, p.y, p.z])
                }
                await collection.insertOne(doc);
                left++
                count++
            }
            if (rightHandLandmarks) {
                let doc = {
                    gesture: name,
                    handedness: 'right',
                    landmarks: rightHandLandmarks.map(p => [p.x, p.y, p.z]),
                }
                await collection.insertOne(doc);
                right++;
                count++
            }

        }

        total += count;
        
        console.log('saved', {hand: name, total: count, left, right})

    }

    console.log(`total ${total} gestures saved.`)

}
let run = async () => {


    
}


let init = async () => {
    await connect();
    await run();
    // console.log(ObjectId)
    // await test();
}


init();