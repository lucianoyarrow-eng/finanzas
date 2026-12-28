# Finanzas

App personal para registrar gastos e ingresos desde el iPhone. Los datos viven en un Google Sheets propio.

**Estado:** completa. Registro, dashboard, movimientos, distribución, recurrentes y modo sin internet.

## Cómo está armado

| Pieza | Dónde vive |
|---|---|
| Datos | Google Sheets. La hoja `Transacciones` es la única fuente de verdad |
| API | `apps-script/Codigo.gs`, pegado en el Apps Script de ese Sheets |
| App | `docs/`, publicada con GitHub Pages. HTML, CSS y JavaScript sin librerías |
| Pruebas | `pruebas/` |

Este repositorio es público, porque GitHub Pages gratis lo exige. **Nunca** guardes aquí el token, la URL de la API ni datos personales.

## Hojas

- **Transacciones:** no cambies el orden de las columnas.
- **Config:** año (celda `B1`), categorías, fuentes, recurrentes y distribución mensual. La app escribe en las dos últimas.
- **Enero a Diciembre y Resumen:** solo fórmulas. No escribas en ellas.

"Disponible" es lo asignado a *Para gastar* menos lo gastado; sin distribución definida, ingresos menos gastos.
El dashboard de la app usa esa misma regla y guarda una copia de cada año en el teléfono para abrir sin internet.
"Tasa de ahorro" es ahorrado entre ingresos; lo invertido se muestra aparte.

## Uso

- **Registrar:** monto, categoría y guardar. Cada movimiento queda primero en el teléfono y después se envía a Google.
- **Resumen:** disponible, cuánto puedes gastar por día, tu objetivo diario, gasto por categoría (toca una para ver sus gastos), comparación con el mes anterior e historia del año. El objetivo se guarda solo en el teléfono. Desde ahí se abre la **distribución** del mes.
- **Movimientos:** lista del mes. Toca uno para editarlo o borrarlo.
- **Recurrentes:** suscripciones y otros pagos fijos. Google los registra solo, entre las 5 y las 6 de la mañana. En un mes corto usa el último día.
- **Engranaje, arriba a la derecha:** la conexión con Google Sheets.

### Sin internet

- Lo que registras queda "sin enviar" y se envía al volver la señal, al abrir la app o al tocar **Enviar ahora**. iOS no permite enviarlo con la app cerrada.
- Un movimiento sin enviar se puede editar y borrar. Para cambiar uno que ya está en Google hace falta conexión.
- Cada movimiento lleva un ID único: reintentar no lo duplica.
- No borres la app del iPhone con movimientos sin enviar: se perderían.

## Instalación de la API

1. Crea un Google Sheets nuevo y abre **Extensiones > Apps Script**.
2. Reemplaza todo el contenido de `Código.gs` por el de `apps-script/Codigo.gs` y guarda.
3. Ejecuta `setup` y autoriza los permisos.
4. Publica con **Implementar > Nueva implementación > Aplicación web**: ejecutar como *Yo*, acceso *Cualquier usuario*.
5. Abre la URL terminada en `/exec`: debe responder `"ok":true`. Con `?prueba=hoja` al final comprueba el acceso al Sheets.
6. Ejecuta `probarApi`: crea un gasto de prueba, revisa las fórmulas y lo borra.

El token se crea solo y está en **Configuración del proyecto > Propiedades de la secuencia de comandos**.

## Publicar la app

1. En GitHub, **Settings > General > Danger Zone > Change visibility**: público.
2. **Settings > Pages**: *Deploy from a branch*, rama `main`, carpeta `/docs`, **Save**.
3. En el iPhone, abre la dirección en Safari, agrégala a la pantalla de inicio y ábrela desde el ícono.
4. Escribe la URL de la API y el token. Se guardan solo en ese dispositivo.

Cada cambio que llega a `main` se publica solo. El iPhone lo descarga al abrir la app y lo muestra la vez siguiente.

## Mantenimiento

- **Si cambias algo en `docs/`:** ejecuta `npm run version` dentro de `pruebas/` antes del commit. Sin eso, el iPhone sigue mostrando la versión anterior.
- **Cambiar de año:** escribe el año nuevo en `Config!B1`. Las transacciones anteriores se conservan.
- **Agregar una categoría:** escríbela en la siguiente celda libre de su columna en `Config` (máximo 20 categorías y 10 fuentes).
- **Renombrar una categoría:** cambia también ese nombre en las transacciones antiguas, o dejarán de sumar en su categoría.
- **Actualizar el código:** pégalo, guarda y ve a **Implementar > Administrar implementaciones (o "Gestionar") > Editar > Versión: Nueva versión**. Sin ese paso sigue activa la versión anterior. La URL no cambia.
- **Si el token se filtra:** ejecuta `regenerarToken` y pon el nuevo en el iPhone.
- **Repetir `setup`:** es seguro. No borra transacciones ni Config; solo rehace las vistas.

## Pruebas

```bash
cd pruebas
npm install
npm test
```

Ejecutan la API contra un Google Sheets simulado y la app en un navegador, si Playwright está instalado.
No reemplazan a `probarApi`, que corre en Google, ni a la prueba en un iPhone real.

## Licencias

La tipografía Hanken Grotesk usa la licencia SIL OFL (`docs/fuentes/LICENCIA-OFL.txt`). El ícono de engranaje es de Phosphor Icons (MIT).
