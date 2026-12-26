// Detección de manos con MediaPipe Hand Landmarker (local, sin internet).

import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

export const HAND_CONNECTIONS = HandLandmarker.HAND_CONNECTIONS;

const WASM_PATH = '/mediapipe/wasm';
const MODEL_PATH = '/models/hand_landmarker.task';

function options(delegate) {
  return {
    baseOptions: { modelAssetPath: MODEL_PATH, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  };
}

/** Crea el detector. Intenta GPU y si falla usa CPU. */
export async function createHandTracker() {
  const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
  try {
    const landmarker = await HandLandmarker.createFromOptions(fileset, options('GPU'));
    return { landmarker, delegate: 'GPU' };
  } catch (err) {
    console.warn('GPU no disponible, usando CPU', err);
    const landmarker = await HandLandmarker.createFromOptions(fileset, options('CPU'));
    return { landmarker, delegate: 'CPU' };
  }
}

const KEY_POINTS = [0, 5, 9, 17, 4, 8];

/** true si dos manos detectadas están encimadas (es la misma mano). */
function handsOverlap(a, b) {
  let sum = 0;
  for (const i of KEY_POINTS) sum += Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y);
  return sum / KEY_POINTS.length < 0.05;
}

/**
 * Convierte el resultado de MediaPipe a una lista simple de manos.
 * label = mano real de la persona ('Left' / 'Right').
 */
export function parseResult(result) {
  const hands = [];
  for (let i = 0; i < result.landmarks.length; i++) {
    const cat = result.handedness[i]?.[0];
    hands.push({
      label: cat?.categoryName ?? `Hand${i}`,
      score: cat?.score ?? 0,
      landmarks: result.landmarks[i], // normalizados 0..1 en la imagen
      world: result.worldLandmarks[i], // metros, centrados en la mano
    });
  }
  // A veces MediaPipe detecta LA MISMA mano dos veces (una como izquierda y otra
  // como derecha, encimadas). Si están casi en el mismo lugar, quedarse con una.
  if (hands.length === 2 && handsOverlap(hands[0].landmarks, hands[1].landmarks)) {
    hands.splice(hands[0].score >= hands[1].score ? 1 : 0, 1);
  }

  // Si las dos salen con la misma etiqueta, las distinguimos por posición.
  if (hands.length === 2 && hands[0].label === hands[1].label) {
    const [a, b] = hands;
    // En la imagen sin espejo, tu mano derecha queda a la izquierda (x menor).
    if (a.landmarks[0].x < b.landmarks[0].x) {
      a.label = 'Right';
      b.label = 'Left';
    } else {
      a.label = 'Left';
      b.label = 'Right';
    }
  }
  return hands;
}
