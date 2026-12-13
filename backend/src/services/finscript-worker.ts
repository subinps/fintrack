import { parentPort, workerData } from 'node:worker_threads';
import { runFinScript, type FinScriptEnv, type FinScriptRunOptions } from './finscript';

interface WorkerPayload {
    source: string;
    env: Omit<FinScriptEnv, 'log' | 'post' | 'notify'>;
    options?: FinScriptRunOptions;
}

const payload = workerData as WorkerPayload;

const result = runFinScript(
    payload.source,
    {
        ...payload.env,
        log: () => {},
        post: () => {},
        notify: () => {},
    },
    payload.options,
);

parentPort?.postMessage(result);
