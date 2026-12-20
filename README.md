<p align="center">
  <img src="apps/mobile/assets/icon.png" alt="Pulso & Plato" width="110" style="border-radius: 24px;" />
</p>

<h1 align="center">Pulso &amp; Plato</h1>

<p align="center">
  <strong>App personal de nutrición, recetas y entrenamiento adaptativo impulsada por Google Gemini.</strong><br/>
  100% autónoma en tu dispositivo Android o Web — sin servidores externos, sin suscripciones y con tus datos siempre locales.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React_Native-Expo-059669?style=flat-square&logo=expo&logoColor=white" alt="Expo" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/IA-Google_Gemini-4F46E5?style=flat-square&logo=google&logoColor=white" alt="Google Gemini" />
  <img src="https://img.shields.io/badge/Plataforma-Android_%26_Web-0F172A?style=flat-square&logo=android&logoColor=white" alt="Android & Web" />
</p>

---

## ¿Qué hace Pulso & Plato?

**Pulso & Plato** es una aplicación de seguimiento nutricional y deportivo diseñada para funcionar directamente en tu teléfono con tu propia **API Key de Google Gemini**. En lugar de ser un contador estático de calorías, cruza en tiempo real **lo que comes**, **tus días y horas de entrenamiento**, **tu evolución InBody (Músculo, Grasa Corporal y Grasa Visceral)**, **tus alergias/descartes** y **los medicamentos o suplementos que tomas** para ajustar tu alimentación cada día.

---

## Capturas de la aplicación

<table>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/01-hoy.png" alt="Pantalla Hoy" width="240" /><br/>
      <sub><strong>Hoy</strong> · Anillo de macros, hidratación y SOS Post-Entreno automático</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/02-plan.png" alt="Pantalla Plan" width="240" /><br/>
      <sub><strong>Plan</strong> · Rebalanceo inteligente según calendario, InBody y reglas</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/06-calendario.png" alt="Calendario de entrenamientos" width="240" /><br/>
      <sub><strong>Calendario</strong> · Días de gimnasio con hora exacta e historial visual</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <img src="docs/screenshots/03-entreno.png" alt="Pantalla Entreno" width="240" /><br/>
      <sub><strong>Entreno</strong> · Lectura por capturas de gimnasio, Google Health y bicicleta</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/04-progreso.png" alt="Pantalla Progreso e InBody" width="240" /><br/>
      <sub><strong>Progreso</strong> · Análisis InBody (% de cambio), alergias y medicamentos</sub>
    </td>
    <td align="center" width="33%">
      <img src="docs/screenshots/05-recetas.png" alt="Pantalla Recetas" width="240" /><br/>
      <sub><strong>Recetas</strong> · Desglose nutricional por ingrediente y porciones en gramos</sub>
    </td>
  </tr>
</table>

---

## Funcionalidades principales

### 1. Registro diario de nutrición (`Hoy`)
- **Registro flexible**: escribe tu comida en lenguaje natural, sube una foto del plato o escanea el **código de barras** (catálogo Open Food Facts Chile + búsqueda por nombre + lectura de tabla nutricional por foto con caché local).
- **Agrupación automática**: múltiples registros en el mismo horario (*Desayuno, Almuerzo, Colación, Once*) se agrupan bajo una misma tarjeta editable.
- **Edición fina por ingrediente**: edita la porción de cada alimento individual (gramos, ml, rebanadas, tazas o porcentajes), quita elementos o suma ingredientes nuevos recalculando macros al instante.
- **Comidas favoritas e historial**: navega días anteriores, copia comidas pasadas a hoy o guarda tus comidas habituales como favoritas.
- **Contador de hidratación configurable**: define el tamaño de tu vaso (ej. `300 ml`) y tu meta diaria en litros.

### 2. Calendario interactivo y `SOS Post-Entreno` automático
- **Planificación de entrenamientos**: al tocar la fecha en **Hoy** se abre un calendario mensual con indicadores de comidas registradas, entrenos hechos y **días programados con icono de pesa y hora exacta** (con opción rápida de repetir semanalmente).
- **Menús adaptados al horario de ejercicio**: en días marcados con gimnasio o bicicleta, el **Plan** diseña Desayuno, Almuerzo y Once alrededor de tu hora de entrenamiento.
- **SOS Post-Entreno automático**: en días con entrenamiento programado, se habilita automáticamente una comida final de recuperación post-entreno (rápida `<3 min`, liviana y proteica) al final del día, cuadrada con lo que ya comiste.

### 3. Plan diario y Rebalanceo inteligente (`Plan`)
- Genera ideas reales para tus comidas restantes cruzando:
  - Comidas de ayer y lo ya consumido hoy.
  - Día y hora de entrenamiento en tu calendario.
  - Último examen **InBody** y sus tendencias (`%` de cambio en MME, masa grasa y grasa visceral).
  - **Alergias, comidas descartadas y reglas digestivas** (tolerancia cero a ingredientes excluidos).
  - **Pastillas y suplementos activos**.
- Selección en 1 toque para pasar cualquier plato sugerido directo a **Hoy**.

### 4. Entrenamiento por capturas (`Entreno`)
- **Gimnasio por capturas múltiples**: selecciona juntas las capturas de tus ejercicios y la de Google Health para extraer series, pesos, volumen total, frecuencia cardíaca y calorías quemadas.
- **Bicicleta por captura**: extrae duración, distancia, velocidad promedio, gasto calórico, FC prom/máx, carga cardiovascular y minutos en zona desde Fitbit, Google Fit, Strava o Garmin.
- Las imágenes solo se analizan y **nunca se almacenan** en el teléfono.

### 5. Progreso, InBody y Medicamentos (`Progreso`)
- **Seguimiento InBody**: lee hojas impresas de exámenes InBody (*Peso, MME, Masa Grasa Corporal, PGC y Nivel de Grasa Visceral*) y calcula automáticamente el **% de subida o bajada** respecto al examen anterior.
- **Objetivos combinados**: soporta metas simples o combinadas (ej. *Recomposición + Perder grasa*).
- **Pastillas y suplementos**: registra lo que tomas para que la IA investigue indicaciones, beneficios y cuidados nutricionales/deportivos, integrándolo en tu plan.

### 6. Recetario inteligente (`Recetas`)
- Crea recetas usando medidas chilenas habituales (*g, ml, cucharada, cucharadita, taza, unidad, rebanada, scoop, pizca*).
- Genera un **cuadro de desglose nutricional por ingrediente** y peso total estimado.
- Al agregar a **Hoy**, indica **exactamente cuántos gramos comiste** (calibrando el peso total de la receta si la pesas en balanza) para calcular calorías y macros proporcionales.

### 7. Compartir entre usuarios de la app, Widget Android y Tema Claro/Oscuro
- **Compartir comidas y recetas (entre usuarios de Pulso & Plato)**: pensado exclusivamente para personas que **también tienen instalada Pulso & Plato** (por ejemplo pareja o familia). Puedes enviar cualquier comida o receta por WhatsApp mediante un código propio de la app (`[PP:...]`) o como archivo `.json` para que la otra persona la importe en su pestaña **Hoy** o **Recetas** con alerta automática de sus propias alergias (no es compatible con apps de terceros).
- **Coach AI**: accesible desde el botón circular superior en **Hoy** para consultar dudas o registrar comidas conversando.
- **Widget para Android**: muestra el avance diario de calorías, proteína, carbohidratos y grasas en la pantalla de inicio con acceso directo a *Ingresar Comida*.
- **Tema Claro y Oscuro** + **Respaldo local completo en archivo `.json`** desde **Ajustes**.

---

## Privacidad y arquitectura

- **100% local en el dispositivo**: todo tu historial se guarda únicamente en `AsyncStorage` dentro de tu teléfono.
- **Tu propia API Key de Gemini**: se almacena de forma cifrada con `expo-secure-store` en Android y se conecta directamente desde tu dispositivo a la API de Google Gemini.
- **Cuentas personales independientes**: pensada para uso individual (cada persona instala la app en su teléfono con su propia clave y sus propios datos).

---

## Estructura del proyecto

```text
PulsoyPlato/
├── apps/
│   └── mobile/                 # App principal (React Native + Expo + TypeScript)
│       ├── assets/             # Icono personalizado, splash y recursos Android
│       └── src/
│           ├── components/     # Calendario, InBody, Macros, Escáner, Editar/Compartir
│           ├── context/        # Auth local y ThemeProvider (Claro / Oscuro)
│           ├── local/          # Motor Gemini, DB local, nutrición y códigos de barras
│           ├── screens/        # Hoy, Plan, Entreno, Progreso, Recetas, Coach AI, Ajustes
│           ├── services/       # Capa de servicios locales y almacenamiento seguro
│           ├── theme/          # Paletas semánticas y sombras nativas
│           ├── types/          # Tipos TypeScript
│           └── widgets/        # Widget nativo de Android
├── docs/
│   └── screenshots/            # Capturas de pantalla de la aplicación
└── package.json                # Scripts del workspace
```

---

## Cómo ejecutar el proyecto

### Requisitos
- Node.js 18+
- (Opcional para IA en vivo) Una API Key gratuita o Pay-as-you-go de [Google AI Studio](https://aistudio.google.com/apikey)

### 1. Instalar dependencias
```bash
cd apps/mobile
npm install
```

### 2. Previsualizar en el navegador (PC Web)
Desde la raíz del repositorio:
```bash
npm run dev:web
```

### 3. Verificar tipos TypeScript
```bash
npm run typecheck:mobile
```

### 4. Compilar APK para Android (EAS Build)
```bash
cd apps/mobile
npx eas-cli build --platform android --profile preview
```

---

## Licencia

Consulta el archivo [LICENSE](LICENSE) en este repositorio.
