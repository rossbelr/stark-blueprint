# Plan de implementación — stark-blueprint

> Objetos 3D estilo holograma proyectados en la pared, controlados con las manos (sin tocar nada).
> Regla: **cada etapa se prueba antes de pasar a la siguiente.** Marcar `[x]` al terminar.

---

## Cómo funciona

```
Cámara (Mac / iPhone) ──► MediaPipe (manos + cabeza) ──► Gestos (pellizco, giro, dos manos)
                                                                │
                                                                ▼
Proyector (pantalla extendida) ◄── Three.js (escena holograma) ◄── Lógica de interacción
```

- El **proyector solo muestra**. La **cámara solo ve** las manos (y después la cabeza).
- Todo corre local en Chrome, en la Mac.

## Decisiones técnicas

| Tema | Decisión | Por qué |
|---|---|---|
| App | Web local, HTML + JS (módulos ES) | Rápida de iterar |
| Servidor | Vite (`npm run dev`) | Recarga automática, maneja paquetes de npm |
| 3D | Three.js | Estándar, fácil para wireframes y efectos |
| Manos | MediaPipe Hand Landmarker (GPU) | 21 puntos por mano, 2 manos, rápido en M4 Max |
| Líneas gruesas | `LineSegments2` + `LineMaterial` | `linewidth` normal no funciona en Mac |
| Brillo | `UnrealBloomPass` | Efecto holograma |
| Suavizado | Filtro One Euro | Quita temblor sin agregar mucho retraso |
| Ajustes | `localStorage` | Guarda calibración y cámara |
| Modelo y wasm | Locales en `public/` (se preparan con `npm install`) | Funciona sin internet |

---

## MVP — 3 etapas

### Etapa 1 — "Veo mis manos"
- [ ] Proyecto Vite + dependencias + script que prepara modelo y wasm
- [ ] Página negra + FPS
- [ ] Selector de cámara (Mac / iPhone), recuerda la elegida
- [ ] Vista previa de la cámara con los 21 puntos por mano
- [ ] Cursor por mano (espejo) con suavizado One Euro
- [ ] FPS de detección + ms por cuadro
- [ ] Atajos: `V` vista cámara, `H` HUD, `F` pantalla completa

**Prueba:** ves tu cámara, los puntos siguen tus dedos, el cursor no tiembla con la mano quieta, detección ≥ 25 FPS, puedes cambiar al iPhone.

### Etapa 2 — "Agarro hologramas"
- [ ] Escena Three.js: icosaedro, cubo, toroide en wireframe cian grueso + bloom
- [ ] Giro lento cuando nadie los toca; se iluminan al pasar el cursor
- [ ] Pellizco (3D, normalizado por tamaño de mano, con histéresis)
- [ ] Pellizco = agarrar el objeto más cercano; mover la mano = moverlo
- [ ] Girar la muñeca = girar el objeto (zona muerta + suavizado; `T` lo apaga)
- [ ] Dos manos = agrandar/achicar (+ girar como volante), con límites
- [ ] `R` reiniciar objetos

**Prueba:** 20 de 20 pellizcos funcionan, no se suelta solo, giras 90° sin saltos, escalas suave con dos manos.

### Etapa 3 — "En la pared"
- [ ] Calibración con `C` (3-2-1, mover la mano 4 s por tu área cómoda; se guarda)
- [ ] Ayuda en pantalla con `?`
- [ ] Prueba con el proyector (checklist abajo)
- [ ] Video corto + README básico

**Checklist del proyector** (antes de prender: base estable, **nunca mirar el lente**):
1. Elegir pared (lateral es lo ideal). 1.3 m ≈ 1.1 m de ancho; 2 m ≈ 1.65 m.
2. HDMI → Ajustes del Sistema → Pantallas → **Extender**.
3. Chrome al proyector → `F`.
4. Cámara **de frente** (máx. 30-45°).
5. Cuarto oscuro con **una luz suave hacia tus manos**.
6. Calibrar (`C`).

**Prueba:** 5 minutos moviendo objetos en la pared sin fallas grandes.

---

## Después del MVP

1. **Seguimiento de cabeza (siempre activo)** — MediaPipe Face Landmarker; la perspectiva de la escena cambia cuando te mueves (proyección off-axis), para dar profundidad.
2. **Modelos que se desarman** — piezas separadas, vista explotada, agarrar piezas sueltas.
3. **Modelo de gestos propio (IA/ML)** — grabar datos etiquetados → features normalizados → reglas simples vs. modelo chico (MLP/árbol) → accuracy, F1, matriz de confusión, latencia, agarres falsos/min → exportar al navegador y comparar en vivo.
4. **Voz tipo Jarvis** — micrófono de la Mac, Whisper (voz → texto), modelo de lenguaje para comandos, respuesta con voz. Servidor local chico con WebSocket.
5. **Sonidos y paneles flotantes** — sonidos de interfaz; paneles de clima y entregas (fuente por decidir).
6. **Demo y GitHub** — video, GIF, README con arquitectura y métricas.

---

## Riesgos

| Riesgo | Solución |
|---|---|
| Cuarto oscuro → la cámara no ve las manos | Luz suave hacia las manos, no a la pared |
| Cámara de lado | De frente, máx. 30-45° |
| Temblor | One Euro + calibración |
| Pellizcos falsos | Histéresis + normalizar por tamaño de mano |
| Retraso | GPU, video 720p, medir ms por cuadro |
| Proyector (láser) | Nunca mirar el lente; base estable; apagarlo al terminar |
