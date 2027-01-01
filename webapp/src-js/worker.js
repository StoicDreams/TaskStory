import wasmInit, * as procs from '/webapp.js';
const AsyncFunction = (async () => { }).constructor;

// Calls can arrive while the WebAssembly is still loading, so each one waits for it.
const ready = wasmInit();
// Each call reports a failed load. This only keeps it from also counting as an unhandled error.
ready.catch(() => { });

// Listen for messages from the main thread
self.onmessage = async (msg) => {
    if (!msg.isTrusted) return;
    const { id, run, data } = msg.data;
    const result = await processMessage(run, data);
    const response = { id: id, message: result };
    postMessage(response);
};

async function processMessage(run, data) {
    if (!run) return { ok: false, msg: 'Missing run' };
    try {
        await ready;
    } catch (ex) {
        return { ok: false, msg: `The worker failed to load: ${ex}` };
    }
    const proc = procs[run];
    if (typeof proc === 'function') {
        try {
            if (proc.constructor === AsyncFunction) {
                return { ok: true, msg: await proc(...data) };
            } else {
                return { ok: true, msg: proc(...data) };
            }
        } catch (ex) {
            console.error('worker proc failed', ex);
            return { ok: false, msg: ex };
        }
    }
    return { ok: false, msg: `The worker has no function named ${run}` };
}

// Optional: Handle errors originating from the worker itself
self.onerror = (error) => {
    console.error("Unhandled error in worker:", error);
};
