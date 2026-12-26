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
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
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
