# Finanzas

App personal para registrar gastos e ingresos desde el iPhone. Los datos viven en un Google Sheets propio.

**Estado:** Fase 1 (Sheets + API). Siguen: app en el iPhone, dashboard, y edición/recurrentes/offline.

## Cómo está armado

| Pieza | Dónde vive |
|---|---|
| Datos | Google Sheets. La hoja `Transacciones` es la única fuente de verdad |
| API | `apps-script/Codigo.gs`, pegado en el Apps Script de ese Sheets |
| App | `docs/`, publicada con GitHub Pages (Fase 2) |
| Pruebas | `pruebas/` |

Este repositorio es público. **Nunca** guardes aquí el token, la URL de la API ni datos personales.

## Hojas

- **Transacciones:** no cambies el orden de las columnas.
- **Config:** año (celda `B1`), categorías, fuentes, recurrentes y distribución mensual. La app escribe en las dos últimas.
- **Enero a Diciembre y Resumen:** solo fórmulas. No escribas en ellas.

"Disponible" es lo asignado a *Para gastar* menos lo gastado; sin distribución definida, ingresos menos gastos.
"Tasa de ahorro" es ahorrado entre ingresos; lo invertido se muestra aparte.

## Instalación de la API

1. Crea un Google Sheets nuevo y abre **Extensiones > Apps Script**.
2. Reemplaza todo el contenido de `Código.gs` por el de `apps-script/Codigo.gs` y guarda.
3. Ejecuta `setup` y autoriza los permisos.
4. Publica con **Implementar > Nueva implementación > Aplicación web**: ejecutar como *Yo*, acceso *Cualquier usuario*.
5. Abre la URL terminada en `/exec`: debe responder `"ok":true`. Con `?prueba=hoja` al final comprueba el acceso al Sheets.
6. Ejecuta `probarApi`: crea un gasto de prueba, revisa las fórmulas y lo borra.

El token se crea solo y está en **Configuración del proyecto > Propiedades de la secuencia de comandos**.

## Mantenimiento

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

Ejecutan la API contra un Google Sheets simulado. No reemplazan a `probarApi`, que corre en Google.
