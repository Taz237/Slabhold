import { parentPort, workerData, type MessagePort } from "node:worker_threads";
import { comparePhotos } from "./align";
import { buildPhotoRecord, type PhotoRecord } from "./features";

/**
 * One chunk of the offline eval. The parent scores the same way; this only shares the cores.
 */

type InPhoto = { id: string; w: number; h: number; rgb: Uint8Array };
type BuildMsg = { kind: "build"; photos: InPhoto[]; port: MessagePort; signal: Int32Array };
type CompareMsg = { kind: "compare"; records: (PhotoRecord | null)[]; pairs: number[]; port: MessagePort; signal: Int32Array };

parentPort?.on("message", (msg: BuildMsg | CompareMsg) => {
  try {
    if (msg.kind === "build") {
      const built = msg.photos.map((photo) => ({ id: photo.id, record: buildPhotoRecord(photo.w, photo.h, photo.rgb) }));
      msg.port.postMessage(built);
    } else {
      const scores: { i: number; j: number; inliers: number; color: number | null; match: boolean }[] = [];
      for (let at = 0; at < msg.pairs.length; at += 2) {
        const i = msg.pairs[at] ?? 0;
        const j = msg.pairs[at + 1] ?? 0;
        const left = msg.records[i];
        const right = msg.records[j];
        const score = !left || !right ? { inliers: 0, color: null, match: false } : comparePhotos(left, right);
        scores.push({ i, j, inliers: score.inliers, color: score.color, match: score.match });
      }
      msg.port.postMessage(scores);
    }
  } finally {
    Atomics.store(msg.signal, 0, 1);
    Atomics.notify(msg.signal, 0);
  }
});

const ready = (workerData as { signal?: Int32Array } | undefined)?.signal;
if (ready) {
  Atomics.store(ready, 0, 1);
  Atomics.notify(ready, 0);
}
