# IronLog · gimnasio + coach de IA (multiusuario)

PWA para registrar entrenamientos, medidas, pasos y comidas, con una **biblioteca de 10 rutinas reconocidas** (H1-H6 crecer, F1-F2 fuerza, D1-D2 definir) adaptadas a entrenar sin compañero, y un **coach de IA (Gemini)** que analiza los datos reales de cada usuario y propone cambios que el usuario aprueba.

Next.js 16 (App Router, TypeScript estricto) · Tailwind v4 · SQLite · entrada con Google · Gemini API (Interactions API) · alojada en un VPS propio (https://ironlog.arryxl.io).

## Funciones

- **Cuentas**: entrada con Google, cerrar sesión y **borrar cuenta con todos los datos**.
- **Onboarding** (se puede retomar y editar): alias, fecha de nacimiento (**solo mayores de 18**), sexo, estatura, peso, objetivo, nivel, días disponibles, equipo del gimnasio, lesiones, país/moneda/presupuesto, restricciones alimentarias, unidades. Aviso de salud y política de privacidad con aceptación explícita; **consentimiento de IA aparte y desactivable**.
- **Rutinas**: la app recomienda 1-2 plantillas con `recommendationRules` (sin que la IA invente rutinas), advierte nivel/sábado/días y deja decidir. «Usar esta rutina» crea una **copia editable** del plan (calendarios clásico/con martes/con jueves, rotación A/B de StrongLifts, cardio, superseries y refuerzos opcionales).
- **Mi semana** (`/semana`): el plan de lunes a domingo, editable día a día, con **bloques extra** en casa, gimnasio o fuera (core, caminata, cardio suave, fuerza con peso corporal, o en blanco). Los bloques extra no cuentan para la asistencia ni la racha, salvo que se marquen como día de entrenamiento. Incluye el chat del coach con el contexto del día que miras; sus propuestas (`propose_week_block`, mover o quitar bloques) se aplican solo si las apruebas.
- **Entrenar**: series en lb o kg por ejercicio, RIR, calentamiento, temporizador, «la última vez», doble progresión (o las reglas propias del programa), «No puedo hacer este» con cadena de alternativas. **Funciona sin señal**.
- **Cómo se hace cada ejercicio**: 125 de los 135 ejercicios traen fotos de la posición inicial y final, que se alternan como una animación corta (o solo la posición a mantener en ejercicios isométricos). Salen al entrenar, en el catálogo y en el selector. Vienen de [free-exercise-db](https://github.com/yuhonas/free-exercise-db) (dominio público). `node scripts/catalog/build-media.mjs` las regenera desde un mapeo revisado a mano, reducidas a 480 px (4,5 MB), y el service worker las guarda para usarlas sin señal. Los GIF de `hasaneyldrm/exercises-dataset` no se usan: son © Gym visual y exigen licencia propia.
- **Progreso**: peso (promedio 7 d), medidas, e1RM por ejercicio, volumen semanal por músculo, asistencia.
- **Nutrición**: metas en **rangos** (Mifflin-St Jeor + objetivo; superávit pequeño para crecer, déficit moderado para definir, con umbral mínimo de seguridad), proteína 1,6-2,2 g/kg, catálogo de alimentos baratos por país con tus precios (orden por costo de 25 g de proteína), estimación de comidas y menús con IA **que apruebas antes de guardar**.
- **Coach IA**: chat con herramientas que leen solo los datos del usuario autenticado, informes semanales, memoria (RAG), propuestas de cambio con aprobación.
- **Admin**: número de usuarios, uso de IA, tamaño de la base y disco del servidor con alerta al 85 % y bloquear/desbloquear cuentas. **No puede leer entrenamientos, medidas ni chats.**

## Catálogo de rutinas (v3)

36 plantillas en `data/seed/rutinas_seed.json`, generadas por `scripts/catalog/build-v3.mjs` sobre la biblioteca v2:

| Grupo | Plantillas |
| --- | --- |
| Hipertrofia | H1-H6 (biblioteca v2), PPL de Metallicadpa 6 y 3 días, PPL de Coolcicada, PHUL, PHAT, GBR de Lyle McDonald, bro split, Fierce 5 |
| Fuerza | F1-F2 (v2), Basic Beginner Routine, GSLP, Starting Strength, 5/3/1 for Beginners, Ivysaur 4-4-8, Texas Method, Madcow, nSuns 5 días, 5/3/1 BBB |
| Definición | D1-D2 (v2) |
| Acondicionamiento | Couch to 5K (NHS), 4×4 noruego, 10×1 de Gibala, sprints tipo Wingate |
| Salud y casos especiales | OMS fuerza + cardio, calistenia (Recommended Routine), mayores / regreso, minimalista 2 días, casa con mancuernas y bandas |

Cada plantilla lleva `source` con su nivel de verificación: **primaria** (autor o página oficial), **comunitaria** (transcripción contrastada: Liftosaur, Lift Vault, wiki de r/Fitness), **síntesis** (IronLog a partir de guías como ACSM 2026, OMS 2020 o NSCA 2019) o **adaptación** (biblioteca v2). Los programas de marca se describen como estructura pública, sin copiar material de pago. Se dejaron fuera, por no poder verificarlos: Candito, Sheiko, PPLUL, las variantes de nSuns de 4 y 6 días, los programas de Nippard, Strong Curves B/C y las tablas de RP.

`lib/analytics/validate.ts` revisa cada plantilla contra la evidencia: volumen semanal (≥4 series como dosis mínima, ~10 para hipertrofia, >30 se marca), ~11 series por sesión, frecuencia, deltoide posterior, abdomen y cargas pesadas en fuerza. Son notas, no bloqueos.

## Arquitectura de datos

Una sola base SQLite en el servidor (`DATA_DIR/ironlog.db`, esquema en `lib/server/db.ts`): cuentas, sesiones, documentos de cada usuario, vectores de memoria, uso de IA y eventos. El catálogo de rutinas y ejercicios va incluido en la app y se sirve por `/api/catalog`.

- **Sin señal**: el navegador guarda una copia en IndexedDB y una cola de cambios (`lib/db/local.ts`). La pantalla muestra la copia más lo pendiente; `/api/sync` envía la cola y trae lo nuevo. Cada cambio lleva un id para aplicarse una sola vez aunque se reintente.
- **Sesión**: cookie `HttpOnly` de 90 días; la base solo guarda su hash. Bloquear o borrar una cuenta la corta al instante.
- **Permisos**: el servidor toma la cuenta de la sesión, nunca de lo que diga el navegador, y solo acepta escrituras en las colecciones de `CLIENT_COLLECTIONS` (`lib/db/ops.ts`). El chat, el uso de IA y los eventos solo los escribe el servidor.

## Puesta en marcha local

```bash
npm install
cp .env.example .env.local     # AUTH_DEV=1 permite entrar sin Google en local
npm run dev                    # http://localhost:3000
```

### Variables de entorno

| Variable | Dónde | Para qué |
|---|---|---|
| `APP_ORIGIN` | servidor | Dirección pública, sin barra final |
| `DATA_DIR` | servidor | Carpeta de la base (por defecto `./.data`) |
| `GOOGLE_CLIENT_ID` | servidor | Cliente OAuth web de Google Cloud. No se usa secreto |
| `GEMINI_API_KEY` | servidor | Clave de Gemini. Nunca llega al navegador |
| `GEMINI_MODEL`, `GEMINI_MODEL_FALLBACK`, `GEMINI_EMBEDDING_MODEL` | servidor | IDs de modelo (verificados el 18-oct-2026) |
| `GEMINI_TIER` | servidor | `free` exige el consentimiento de IA de cada usuario; `paid` lo hace opcional |
| `AI_DAILY_MESSAGES`, `AI_DAILY_TOKENS` | servidor | Cuota diaria por usuario |
| `AI_GLOBAL_DAILY_LIMIT` | servidor | Tope diario de consultas de IA de toda la app |
| `ADMIN_EMAILS` | servidor | Correos con rol admin |

## Pruebas

```bash
npm run test          # unitarias (analytics, plantillas, cuotas, sincronización) y ataques a la API (tests/server)
npm run test:e2e      # Playwright con una base temporal: entrada → onboarding → rutina → entreno sin señal → informe IA → cuota → borrar cuenta
npm run check         # tipos + lint + unitarias + build
```

Las pruebas E2E entran sin Google (`AUTH_DEV=1`) y usan una IA simulada (`AI_FAKE=1`); ninguna de las dos funciona en producción.

## Despliegue
En producción: **https://ironlog.arryxl.io**, en un VPS propio con Docker y Caddy (que obtiene y renueva el certificado HTTPS).

- El código está en `/opt/ironlog/app` y las variables en `/opt/ironlog/.env` (las de `.env.example` más `DOMAIN` y `REDIRECT_DOMAINS`; `APP_ORIGIN` y `DATA_DIR` los pone `deploy/compose.yml`).
- **Cada push a `main` se despliega solo**: `ironlog-deploy.timer` revisa el repo cada 2 minutos (registro: `journalctl -u ironlog-deploy`). Cada commit se intenta una vez; para repetirlo, `deploy/deploy.sh`. Si la compilación falla, la versión en marcha no se toca. La imagen anterior queda como `ironlog-app:previous`.
- SSH solo con llave; fail2ban y el cortafuegos (22, 80, 443) activos.
- Al cambiar de dominio: `DOMAIN` en `.env` y la URI `https://DOMINIO/api/auth/google/callback` en el cliente OAuth de Google Cloud.
- Otros proyectos del mismo VPS: un archivo `.caddy` por proyecto en `/opt/proxy/sites` y la red Docker `proxy`.
- La antigua dirección de Vercel solo redirige aquí (`vercel.json`).

### Copias de seguridad
Los datos viven en el volumen Docker `ironlog_data`: **borrarlo borra los datos de todos**. `ironlog-backup.timer` hace cada día una copia comprobada en `/var/backups/ironlog` y guarda 14 días.

```bash
bash /opt/ironlog/app/deploy/backup.sh                          # copia ahora
bash /opt/ironlog/app/deploy/restore.sh /var/backups/ironlog/ironlog-FECHA.db.gz
```

Esas copias están en el mismo servidor: conviene guardar otra fuera de él.

### Límites
- **Gemini capa gratuita**: límites por proyecto (ver AI Studio) y **uso del contenido para mejorar productos de Google**. Para usuarios reales conviene la capa de pago (`GEMINI_TIER=paid`), que además elimina ese uso de datos.
- **Abuso**: hay límite por usuario y por IP en la entrada, la sincronización y la IA, y un máximo de 50 MB por cuenta.

## Privacidad
Política completa en `/privacidad`. Resumen: cada usuario solo puede leer y escribir sus propios documentos; el admin solo ve metadatos de cuentas y contadores agregados; la IA recibe métricas sin nombre, correo ni fecha de nacimiento, y solo con consentimiento; exportar (JSON/CSV) y borrar la cuenta están en Ajustes; los logs del servidor no incluyen datos de salud.

## Decisiones legales y comerciales pendientes (no técnicas)
1. **Responsable del tratamiento**: quién es (persona o empresa), datos de contacto y un correo para solicitudes de privacidad. Colombia: Ley 1581 de 2012 (datos sensibles de salud requieren autorización expresa) y registro en el RNBD de la SIC si aplica.
2. **Términos y condiciones** (uso, responsabilidad, edad mínima, suspensión de cuentas) revisados por un abogado.
3. **Transferencia internacional de datos** (Hostinger y Google) y su mención en la política.
4. **Modelo comercial**: si habrá cobro, publicidad o empresa detrás → Gemini de pago.
5. **Retención**: plazo de conservación de cuentas inactivas y de copias.
6. **Revisión profesional** del aviso de salud y de los textos de nutrición (nutricionista/médico deportivo).
7. Política para **menores**: hoy se bloquea por fecha de nacimiento declarada; decidir si se necesita verificación adicional.
8. Plan de respuesta ante **incidentes de seguridad** y notificación a usuarios.

## Fuentes de las reglas de coaching
Volumen: Baz-Valle 2022; Schoenfeld 2017. Frecuencia: Schoenfeld 2016. Cercanía al fallo: Refalo 2022. Proteína: Morton 2018. Energía: Mifflin-St Jeor 1990. Creatina: ISSN (Kreider 2017). Programas: StrongLifts 5×5, GZCLP, PHUL, PPL, Arnold split (ver `data/seed/rutinas_seed.json`). Son heurísticas, no consejo médico.
