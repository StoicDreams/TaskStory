window.addEventListener('DOMContentLoaded', () => {
    if (!window.Worker) {
        console.log("Web Workers are not supported.");
        return;
    }
    const myWorker = new Worker(new URL('/worker.js', import.meta.url), { type: 'module' });
    const messages = {};
    myWorker.onmessage = (msg) => {
        if (!msg.isTrusted) return;
        const { id, message } = msg.data;
        if (id) {
            messages[id] = message;
        }
    };
    const workerObject = new Object()
    const workerProxy = new Proxy(workerObject, {
        get(_,name) {
            const func = webui.toSnake(name).replace(/-/g,'_');
            return async function(...args) {
                const msg = { id: webui.uuid(), run: func, data: args };
                myWorker.postMessage(msg);
                let counter = 0;
                while (counter++ < 60000) {
                    if (messages[msg.id]) {
                        const result = messages[msg.id];
                        delete messages[msg.id];
                        if (result.ok) return result.msg;
                        throw result.msg;
                    }
                    await webui.wait(10);
                }
                throw 'Message never returned';
            }
        }
    })
    webui.worker = workerProxy;
    myWorker.onerror = (error) => {
        console.error('Main thread: Worker error:', error);
    };
});