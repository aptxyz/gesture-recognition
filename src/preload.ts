
import { ipcRenderer, contextBridge } from "electron";

declare global {
    const electronAPI: {
        fullscreen(): void;
        reload(): void;
        devTools(): void;
        save(data: object): void;
        pathResolve(file: string): string;
        saveModel(arg: {jsonFilename: string, binFilename: string, labels: object}): void;
        readDir(dir: string): string[];
        loadModelLabels(): string[];
        loadData(): string;
    }
}


const init = async () => {

    const electronAPI = {
        reload: () => ipcRenderer.send('reload'),
        fullscreen: () => ipcRenderer.send('fullscreen'),
        devTools: () => ipcRenderer.send('devTools'),
        save: (obj: object) => {
            let data = JSON.stringify(obj);
            ipcRenderer.send('save', data);
        },
        pathResolve: async (file: string) => {
            let path = ipcRenderer.invoke('pathResolve', file);
            return path;
        },
        saveModel: async (arg: {jsonFilename: string, binFilename: string, labels: object}) => {
            await ipcRenderer.invoke('saveModel', arg);
            return;
        },
        readDir: async(dir: string) => {
            return await ipcRenderer.invoke('readDir', dir)
        },
        loadData: async () => {
            return await ipcRenderer.invoke('loadData');
        },
        loadModelLabels: async () => {
            return await ipcRenderer.invoke('loadModelLabels');
        }
    }

    contextBridge.exposeInMainWorld('electronAPI', electronAPI)

}

init();
