# Diseño de IronLog

Regla principal: **cada pantalla responde una pregunta y tiene un botón principal**. Lo secundario queda cerrado o a un toque.

## Navegación

| Sección | Pregunta | Desde ahí |
|---|---|---|
| Hoy | ¿Qué hago hoy? | Entrenar, registrar peso, comida y pasos |
| Plan | ¿Cómo es mi semana? | Detalle del plan, Rutinas, Ejercicios |
| Progreso | ¿Voy mejorando? | Fuerza, Cuerpo, Historial, Marcas, Pasos |
| Comida | ¿Cuánta proteína llevo? | Menú, Precios, metas |
| Coach | ¿Qué cambio? | Informe, Memoria |

Ajustes está en el engranaje. Las demás pantallas llevan `PageHeader back`. `/mas`, `/medidas` y `/historial` redirigen.

## Reglas

- Superficies planas, sin degradados ni desenfoque. Un color de acento (verde azulado); ámbar y rojo solo para avisos.
- Un dato aparece en un solo lugar. Nada viejo se muestra como actual: ver `lib/analytics/status.ts`.
- Contenido secundario en `Disclosure`; enlaces a otras pantallas en `LinkList`.
- Rejillas con `minmax(0,1fr)`; los nombres largos bajan de línea, no se cortan.
- Toques de 44 px o más. `e2e/responsive.spec.ts` revisa todas las pantallas a 320, 360, 390, 768, 1024 y 1440 px.

## Se mantiene

- **Contraste AA**: el verde y el coral de la referencia no alcanzan 4.5:1 con texto blanco. Se oscurecieron para texto/botones (`#1f7d68` ≈ 5:1; coral de botón `#b84a33`) y se dejaron los tonos claros solo para rellenos y gráficos. Grises de texto secundario ≥ 4.5:1.
- **Modo oscuro cuidado**: paleta propia (no inversión), respeta `prefers-color-scheme` y se puede forzar en Ajustes sin destello (script en `<head>`).
- **Uso en el gimnasio**: objetivos táctiles ≥ 48 px, teclado numérico (`inputMode`), botón de serie hecha grande, temporizador flotante con vibración, una tarjeta de ejercicio abierta a la vez que avanza sola.
- **Estados vacíos útiles** (qué hacer y por qué) y **esqueletos/splash** de carga.
- **Indicador de conexión**: «Sin conexión · se guarda en el teléfono» y «Sincronizando…» con escrituras pendientes.
- **Escritorio**: barra lateral y una columna centrada; Hoy usa dos.
- **Accesibilidad**: enlace «Saltar al contenido», `aria-label` en todos los controles de ícono, `role="tablist/radiogroup/progressbar/timer"`, diálogos nativos `<dialog>` con foco atrapado y cierre con Esc, foco visible de 3 px.
- **Movimiento**: animaciones cortas de entrada y transición de barras; todo se desactiva con `prefers-reduced-motion`.
- **Fechas y números en español de Colombia** (`es-CO`), coma decimal aceptada en los campos.

## Tokens

Definidos como variables CSS en `app/globals.css` y expuestos a Tailwind con `@theme inline` (`bg-primary`, `text-muted`, `bg-sunken`, etc.). Componentes base en `components/ui.tsx`.
