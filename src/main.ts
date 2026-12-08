import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'path';
import fs from 'fs';
import express from 'express'
import cors from 'cors'
import Multer from 'multer'

// import type multer from 'multer'

const eapp = express();
eapp.use(express.json());
eapp.use(express.urlencoded({ extended: true }));


const storage = Multer.diskStorage({
  destination: function(req,res,cb) {
    cb(null, 'public/model')
  },
  filename: function(req,file,cb) {
    cb(null, file.fieldname)
  }
})
const upload = Multer({storage});

eapp.use(cors());

eapp.post("/upload", upload.any(), (req, res) => {

  res.end();

});

eapp.listen(5000, () => {
  console.log(`Server started...`);
});



// Handle creating/removing shortcuts on Windows when installing/uninstalling.
if (require('electron-squirrel-startup')) {
  app.quit();
}

let mainWindow: BrowserWindow;

const createWindow = () => {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 720,
    height: 405,
    useContentSize: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  // and load the index.html of the app.
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }

  // Open the DevTools.
  mainWindow.webContents.openDevTools();
};

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on('ready', createWindow);

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  // On OS X it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and import them here.

ipcMain.on('reload', () => {mainWindow.reload()} )
ipcMain.on('fullscreen', () => {mainWindow.setFullScreen(!mainWindow.isFullScreen())})
ipcMain.on('devTools', () => {mainWindow.webContents.toggleDevTools();})
ipcMain.on('save', (ev, data) => {
    fs.writeFileSync('src/data.json', data)
});
ipcMain.handle('pathResolve', (ev, file: string) => {
    let root = path.dirname(path.dirname(path.resolve(__dirname)));
    let resolvedPath = path.resolve(root, file);
    return resolvedPath;
})
ipcMain.handle('saveModel', (ev, arg: {jsonFilename: string, binFilename: string, labels: object}) => {

    // let {binStr, json, jsonPath, binPath} = arg;
    const {jsonFilename, binFilename, labels} = arg;

    fs.renameSync('public/model/model.json', `public/model/${jsonFilename}`);
    fs.renameSync('public/model/model.weights.bin', `public/model/${binFilename}`);

    let json = JSON.parse(fs.readFileSync(`public/model/${jsonFilename}`, {encoding: 'utf-8'}));

    json.labels = labels;
    json.weightsManifest[0].paths = [binFilename]

    fs.writeFileSync(`public/model/${jsonFilename}`, JSON.stringify(json))
    
    return;

})
ipcMain.handle('readDir', (ev, dir: string) => {
    let files = fs.readdirSync(dir);
    return files;
})

ipcMain.handle('loadModelLabels', () => {

  let dir = fs.readdirSync('public/model');
  let json = dir.findLast((v) => v.match(/^\d{8}_\d{6}_model_acc\d{3}\.json$/))

  let labels = JSON.parse(fs.readFileSync(`public/model/${json}`, {encoding: 'utf-8'})).labels

  return labels;

})

ipcMain.handle('loadData', () => {

  let data = JSON.parse(fs.readFileSync('src/data.json').toString());
  return data;

})