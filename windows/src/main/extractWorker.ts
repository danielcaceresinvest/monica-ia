// Worker thread that unpacks a model archive, so decompressing ~200 MB never stalls the main process.
import { parentPort, workerData } from 'node:worker_threads';
import { extractTarBz2 } from './models';

const { archive, into } = workerData as { archive: string; into: string };
extractTarBz2(archive, into).then(
  () => parentPort?.postMessage({ ok: true }),
  (error) => parentPort?.postMessage({ ok: false, message: String(error) }),
);
