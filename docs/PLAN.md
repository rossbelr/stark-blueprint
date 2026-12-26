# Plan de implementación — stark-blueprint

> Objetos 3D estilo holograma proyectados en la pared, controlados con las manos (sin tocar nada).
> Regla: **cada paso se prueba antes de pasar al siguiente.** Marcar `[x]` al terminar.

---

## Cómo funciona

```
Cámara (Mac / iPhone) ──► MediaPipe Hand Landmarker ──► Gestos (pellizco, giro, dos manos)
                                                              │
                                                              ▼
Proyector (pantalla extendida) ◄── Three.js (escena holograma) ◄── Lógica de interacción
```

- El **proyector solo muestra**. La **cámara solo ve** las manos.
- Todo corre local en el navegador (Chrome) en la Mac.

## Decisiones técnicas

| Tema | Decisión | Por qué |
|---|---|---|
| App | Web local, HTML + JS (módulos ES) | Rápida de iterar, corre en la Mac sin instalar nada raro |
| Servidor de desarrollo | Vite (`npm run dev`) | Recarga automática, maneja `import` de npm |
| 3D | Three.js | Estándar, fácil para wireframes y efectos |
| Manos | MediaPipe Hand Landmarker (GPU) | 21 puntos por mano, 2 manos, rápido en M4 Max |
| Líneas gruesas | `LineSegments2` + `LineMaterial` | `linewidth` normal no funciona en Mac |
| Brillo | `UnrealBloomPass` | Efecto holograma |
| Suavizado | Filtro One Euro | Quita temblor sin agregar mucho retraso |
| Ajustes | `localStorage` | Guarda calibración y cámara elegida |
| Modelo de manos | Local en `public/models/` (se descarga con un script) | Funciona sin internet en la demo |

## Estructura (se va armando)

```
stark-blueprint/
├── index.html
├── package.json
├── scripts/download-models.sh
├── public/models/            # hand_landmarker.task (no se sube, se descarga)
├── src/
│   ├── main.js               # arranque y loop
│   ├── camera.js             # selector de cámara y stream
│   ├── hands.js              # MediaPipe
│   ├── filters.js            # One Euro
│   ├── gestures.js           # pellizco, orientación, dos manos
│   ├── interaction.js        # agarrar / mover / girar / escalar
│   ├── scene.js              # Three.js, objetos holograma, bloom
│   ├── calibration.js        # área de movimiento
│   └── hud.js                # FPS, estado, menú
└── docs/PLAN.md
```

---

## Fase 0 — Preparación

- [x] Repo clonado en `~/Proyectos/stark-blueprint`.
- [x] `CLAUDE.md` local con el contexto (en `.gitignore`).
- [x] Este plan.
- [ ] Proyecto Vite + dependencias (`three`, `@mediapipe/tasks-vision`).
- [ ] Script para descargar el modelo de manos.

**Prueba:** `npm install && npm run dev` abre una página en Chrome.

---

## Fase 1 — MVP (en la pantalla de la Mac, sin proyector)

### 1.1 Página negra + FPS
- Canvas a pantalla completa, fondo negro, contador de FPS.
- **Prueba:** se ve negro con FPS estable (~60 o 120).

### 1.2 Cámara + selector
- Pedir permiso, listar cámaras (Mac, iPhone por Continuidad), cambiar entre ellas.
- Vista previa chiquita en una esquina (se puede ocultar).
- Guardar la cámara elegida.
- **Prueba:** ves tu video; cambias a iPhone y funciona; al recargar recuerda la cámara.

### 1.3 Detección de manos
- MediaPipe con GPU, hasta 2 manos. Dibujar los 21 puntos en la vista previa.
- Mostrar FPS de detección y tiempo por cuadro (ms).
- **Prueba:** los puntos siguen tus dedos; detección ≥ 25 FPS; reconoce izquierda/derecha.

### 1.4 Cursor + suavizado
- Un cursor por mano (punto entre pulgar e índice), efecto espejo.
- Filtro One Euro. Ajustable con teclas.
- **Prueba:** con la mano quieta el cursor no tiembla; al moverte rápido no se queda atrás.

### 1.5 Escena holograma
- Objetos de prueba en wireframe: icosaedro, cubo, toroide.
- Líneas cian gruesas, bloom, giro lento cuando nadie los toca.
- Se iluminan cuando el cursor pasa encima.
- **Prueba:** se ve "Stark" en la pantalla de la Mac y sigue a buen FPS.

### 1.6 Pellizco = agarrar y mover
- Pellizco medido con puntos 3D y normalizado por tamaño de la mano (no depende de la distancia a la cámara).
- Histéresis: un umbral para cerrar y otro para abrir (no se suelta solo).
- Agarra el objeto más cercano al cursor y lo mueve.
- **Prueba:** 20 de 20 pellizcos funcionan; el objeto no se cae mientras lo arrastras.

### 1.7 Girar con la mano
- Mientras agarras: girar la muñeca gira el objeto (orientación de la palma).
- Zona muerta pequeña y suavizado para que no vibre. Se puede apagar con una tecla.
- **Prueba:** giras la mano 90° y el objeto gira parecido, sin saltos.

### 1.8 Dos manos = escalar
- Si las dos manos pellizcan el mismo objeto: separar = agrandar, juntar = achicar.
- Extra: girar las dos manos como volante = giro en el plano.
- Límites de tamaño mínimo y máximo.
- **Prueba:** agrandas y achicas sin saltos; al soltar una mano, la otra sigue agarrando.

### 1.9 Calibración
- Tecla `C`: cuenta 3-2-1 y luego 4 s moviendo la mano por tu área cómoda.
- Ese rectángulo se mapea a toda la pantalla (no tienes que estirarte).
- Se guarda en `localStorage`.
- **Prueba:** después de calibrar llegas a las 4 esquinas con movimientos cómodos.

### 1.10 HUD y atajos
- `F` pantalla completa · `H` ocultar HUD · `V` vista de cámara · `C` calibrar · `R` reiniciar objetos · `T` giro on/off · `?` ayuda.
- **Prueba:** todo funciona con teclado; el HUD no estorba.

### 1.11 Prueba con el proyector
**Antes de prender:** proyector estable, nadie frente al lente, **nunca mirar el lente**.
1. Elegir dónde proyectar (pared lateral es lo ideal).
2. Distancia: 1.3 m ≈ 1.1 m de ancho; 2 m ≈ 1.65 m.
3. HDMI → Ajustes del Sistema → Pantallas → **Extender** (no duplicar).
4. Arrastrar la ventana de Chrome al proyector → `F`.
5. Cámara **de frente** a ti (máx. 30-45°).
6. Cuarto oscuro, pero con **una luz suave** que ilumine tus manos (la cámara necesita verlas).
7. Calibrar (`C`).
- **Prueba:** mueves un objeto en la pared de forma cómoda por 5 minutos sin fallas grandes.

**Fin del MVP →** primer video corto y `README` básico.

---

## Fase 2 — Modelos que se desarman
- Cargar modelos `.glb` con piezas separadas (o armarlos con figuras simples).
- Gesto para "desarmar" (vista explotada) y "armar" con animación.
- Agarrar piezas sueltas.

## Fase 3 — Modelo de gestos propio (la parte de IA/ML)
1. **Captura de datos:** herramienta en la app que graba landmarks + etiqueta (pellizco, puño, palma abierta, apuntar, nada).
2. **Dataset:** varias sesiones, luz distinta, ambas manos. Separar train/val/test por sesión.
3. **Features:** landmarks normalizados (relativos a la muñeca, escala por tamaño de mano).
4. **Modelos:** reglas simples (baseline) vs. modelo chico (MLP / árbol) en Python.
5. **Métricas:** accuracy, F1 por clase, matriz de confusión, latencia (ms), falsos agarres por minuto.
6. Exportar el modelo al navegador (ONNX o TF.js) y comparar en vivo.
7. Resultados en el README (tabla + gráficas).

## Fase 4 — Voz tipo Jarvis
- Micrófono de la Mac. Palabra de activación o tecla.
- Whisper (local) para voz → texto. Modelo de lenguaje para entender comandos.
- Comandos → acciones en la escena ("Jarvis, desarma el motor").
- Voz de respuesta (TTS).
- Necesita un servidor local chico (Node o Python) con WebSocket hacia la app.

## Fase 5 — Sonidos y paneles flotantes
- Sonidos de interfaz (agarrar, soltar, abrir panel).
- Paneles holograma: clima, entregas pendientes (fuente por decidir).

## Fase 6 — Profundidad con la cabeza
- MediaPipe Face Landmarker para saber dónde está tu cabeza.
- Proyección "off-axis": la escena cambia de perspectiva cuando te mueves.
- Modo opcional lentes rojo/azul (anaglifo).

## Fase 7 — Reactor arc (Raspberry Pi 3 + WS2812B)
- **Antes:** confirmar cargador 5 V 2.5 A. Instalar Raspberry Pi OS Lite (**borra la microSD**).
- Anillo WS2812B: alimentación de 5 V aparte para los LEDs si son muchos, tierra común, resistencia en la línea de datos (GPIO18).
- La Mac manda el estado (escuchando / pensando / hablando) por WebSocket o HTTP.
- Animaciones de luz por estado.

## Fase 8 — Demo y GitHub
- Video demo (pantalla + cámara del cuarto).
- README con GIF, cómo instalar, arquitectura, métricas de la Fase 3.

---

## Riesgos y cómo manejarlos

| Riesgo | Solución |
|---|---|
| Cuarto oscuro → la cámara no ve las manos | Luz suave apuntando a las manos, no a la pared |
| Cámara de lado → falla la detección | Cámara de frente, máx. 30-45° |
| Temblor del cursor | Filtro One Euro + calibración |
| Pellizcos falsos | Histéresis + normalizar por tamaño de mano |
| Retraso alto | GPU delegate, video 720p, medir ms por cuadro |
| Proyector (láser) | Nunca mirar el lente; base estable; apagarlo al terminar |
