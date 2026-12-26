// Cámara: listar dispositivos, arrancar el stream y recordar la elegida.

const STORAGE_KEY = 'sb.cameraId';

let currentStream = null;

export function savedCameraId() {
  return localStorage.getItem(STORAGE_KEY);
}

export async function listCameras() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'videoinput');
}

function stopCurrent() {
  if (currentStream) {
    currentStream.getTracks().forEach((t) => t.stop());
    currentStream = null;
  }
}

function constraints(deviceId) {
  return {
    audio: false,
    video: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 60 },
    },
  };
}

/** Arranca la cámara en el <video>. Si la guardada ya no existe, usa la default. */
export async function startCamera(video, deviceId) {
  stopCurrent();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(constraints(deviceId));
  } catch (err) {
    if (deviceId && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')) {
      stream = await navigator.mediaDevices.getUserMedia(constraints(null));
    } else {
      throw err;
    }
  }
  currentStream = stream;
  video.srcObject = stream;
  await video.play();

  const track = stream.getVideoTracks()[0];
  const settings = track.getSettings();
  if (settings.deviceId) localStorage.setItem(STORAGE_KEY, settings.deviceId);
  return { label: track.label, deviceId: settings.deviceId, width: settings.width, height: settings.height };
}
