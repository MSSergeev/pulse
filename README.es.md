# pulse

[English](README.md) · [Русский](README.ru.md) · **Español** · [Français](README.fr.md)

Un mod para Claude Code en la terminal que muestra cuándo llegó cada respuesta y cuánto contexto y cuánto de los límites de tu suscripción llevas usado.

![pulse: la hora bajo cada respuesta, el anillo de contexto y el panel de uso](assets/screenshot.png)

- **La hora bajo cada respuesta.** Un botón `◷ 14:32` bajo el último texto de cada respuesta. Al pulsarlo muestra los segundos, la fecha, cuánto tardó la respuesta y cómo de lleno estaba el contexto en ese momento.
- **Anillo de contexto en la barra de estado.** `○ ◔ ◑ ◕ ●` con un porcentaje, a la derecha de la línea inferior. El porcentaje es de la ventana en la que trabaja la sesión: la de autocompactación si hay una más pequeña (`CLAUDE_CODE_AUTO_COMPACT_WINDOW` o la configuración); si no, la del modelo. Al pulsarlo se abre el panel **Uso**:
  - el contexto, desglosado por categorías;
  - límites de la suscripción (5 horas, semana) con el tiempo que falta para cada reinicio;
  - agentes: cada subagente de la sesión con su tarea, tipo, modelo, esfuerzo, cuánto duró y su proporción de la sesión; al pulsar uno se ven sus tokens y su informe. Los agentes terminados siguen en la lista;
  - qué consume los límites: la conversación principal y cada tipo de subagente;
  - los tokens de la sesión.
- **Línea de estado.** Modelo | esfuerzo | rama de git, commit, `↑`/`↓` commits por subir o por traer | `+añadidas -borradas ?nuevos`, y la carpeta debajo.

No gasta nada: las cifras llegan con las respuestas del modelo y el desglose del contexto es una estimación local. Los importes y proporciones son la estimación del propio Claude Code a precios de la API; `≈` los marca cuando un modelo no tiene precio conocido y se contó a las tarifas de otro.

## Instalación

En Claude Code, en la terminal:

```
/plugin install pulse --marketplace MSSergeev/pulse
```

Responde `y` para añadir el marketplace y elige el ámbito (normalmente user) y el idioma. Desde la terminal del sistema:

```
claude plugin install pulse --marketplace MSSergeev/pulse
```

En la aplicación de escritorio: + junto al cuadro de texto → Plugins → Add marketplace `MSSergeev/pulse` → Add plugin.

Actualizar: `claude plugin update pulse@pulse`.

## Idioma

Inglés, español, francés y ruso. La instalación pregunta cuál usar; para cambiarlo después, `/config`, en la fila de pulse. La elección se guarda en `~/.claude/settings.json` y vale para todas las sesiones.

`auto`, la opción por defecto, toma el idioma de respuesta de Claude Code (el ajuste `language`), después el idioma del sistema (`LC_ALL`, `LC_MESSAGES`, `LANG`) y, si no hay ninguno, inglés.

## Opciones

En `/config`, en las filas de pulse:

- **Zona horaria** para las horas de respuesta y los reinicios: el nombre de una zona (`Europe/Madrid`), `UTC` o un desfase (`+01:00`). Vacía: la del equipo.
- **Línea de estado**: activada por defecto; pulse dibuja la línea en lugar de la salida de un comando `statusLine`. Desactívala para conservar la tuya.

## Requisitos

- Claude Code con soporte para mods (probado en la 2.1.299 y posteriores).
- `python3`, para los tokens de la sesión.

---

¿Has encontrado un error en la traducción? Abre un issue o un pull request.
- `git`, para la línea de estado.
