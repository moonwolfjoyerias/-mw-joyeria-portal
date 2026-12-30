# Funciones de servidor de MW Joyería

Aquí viven tres funciones que corren en el servidor de Firebase (requieren el plan Blaze). Se publican juntas con los pasos de abajo:

1. **Avisos de las notificaciones** de Emprendedoras/Líderes por **WhatsApp y correo** (`correoNotificacionEmprendedoraLider`).
3. **Ticket de cada compra** de una e/l (PDF):
   - **Por correo** (`ticketEmprendedoraLider`): sale solo en cuanto se registra la venta, en la caja de BRILLO o al confirmar un pago en línea.
   - **Por WhatsApp, solo con el botón** (`enviarTicketWhatsapp`): ya NO sale solo. En BRILLO, quien cobra (Staff, Encargado o Admin) aprieta **"Enviar ticket por WhatsApp"** en el ticket de una e/l, al cerrar la venta o después (Tickets de hoy, Documentos, Historial de ventas). Lo manda el mismo bot con la plantilla `mw_ticket` y el PDF. Se puede volver a mandar. Ver "Ticket por WhatsApp con botón", abajo.
2. **Cambiar contraseñas desde Administración** (`cambiarPasswordCuenta`): Configuración → Usuarios y permisos → "Restablecer contraseña" cambia la contraseña real de cualquier cuenta del portal (Staff, Encargado, Admin, Emprendedoras y Líderes). Solo la puede usar una cuenta de Administración activa; el servidor lo revisa en `users/{uid}`. Antes había que correr a mano `scripts/resetear-password.js`.

## Correo de las notificaciones de Emprendedoras/Líderes

`index.js` manda por correo cada notificación **personal** de una e/l (apartados por vencer o cancelados, piezas quitadas, pagos, comisiones, solicitudes aprobadas, etc.) en cuanto se crea. Staff, Encargado y Admin siguen solo con la campana. No se manda correo por las piezas nuevas del catálogo.

- Corre en el servidor de Firebase, así que el correo sale aunque nadie tenga el portal abierto. También cubre los avisos que crea BRILLO MW.
- Envía con [Brevo](https://www.brevo.com): 300 correos al día gratis.
- Manda un solo correo por notificación. En la colección `correosNotificaciones` de Firestore queda el estado de cada envío: `enviado`, `sin_correo` (la e/l no tiene correo registrado) o `error` (con el detalle).
- Usa el campo **Correo** de cada e/l (Admin → Emprendedoras/Líderes). Si la cuenta está de baja o inactiva, no se le manda nada.

## Activarlo (una sola vez)

Requiere que el proyecto `moonwolf-portal` ya esté en el **plan Blaze**.

### 1. Brevo

1. Crea una cuenta gratis en https://www.brevo.com.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**: escribe el correo que aparecerá como remitente (por ejemplo, el de MW Joyería) y confírmalo desde el mensaje que te llega.
3. **SMTP & API → API Keys → Generate a new API key**. Copia la clave y no la pegues en ningún archivo del repositorio, porque es público.

### 2. Ubicación de tu Firestore

En Firebase Console → **Firestore Database**, revisa la ubicación de la base de datos:

| Ubicación de Firestore | Región que vas a escribir |
| --- | --- |
| `nam5` | `us-central1` |
| `eur3` | `europe-west1` |
| Una región sola (ej. `us-east1`) | Esa misma |

### 3. Publicar las funciones desde Google Cloud Shell (no hay que instalar nada)

Antes, asegúrate de que los cambios ya estén en `main` (Cloud Shell descarga el código de ahí).

1. Abre https://shell.cloud.google.com/?project=moonwolf-portal con la cuenta de Google dueña del proyecto.
2. Pega estos comandos, uno por uno:

```bash
git clone https://github.com/moonwolfjoyerias/-mw-joyeria-portal.git
cd ./-mw-joyeria-portal/functions && npm install && cd ..
npx firebase-tools login --no-localhost
npx firebase-tools functions:secrets:set BREVO_API_KEY
npx firebase-tools deploy --only functions
```

- `login`: abre el link que aparece, autoriza con la misma cuenta y pega el código de vuelta.
- `secrets:set`: pega la API key de Brevo cuando la pida. Queda guardada en Secret Manager de Google, no en el código.
- `deploy` pregunta tres datos:
  - `REMITENTE_CORREO`: el correo que verificaste en Brevo.
  - `REMITENTE_NOMBRE`: Enter para dejar "MW Joyería".
  - `REGION_FUNCIONES`: la región del paso 2.

### 4. Probar

**Contraseñas:** como Admin, en Configuración → Usuarios y permisos, usa "Restablecer contraseña" con una cuenta de prueba y entra con la nueva contraseña. Si aparece "La función para cambiar contraseñas todavía no está publicada", falta el paso 3.

**Correo:**

1. Ponle tu propio correo a una e/l de prueba.
2. Genera un aviso para ella. Por ejemplo, en Apartados quítale una pieza o marca "No depositó".
3. Revisa la bandeja de entrada y también la de spam.
4. En Firestore → `correosNotificaciones` aparece el estado de ese envío.

Si algo falla, el detalle aparece en Firebase Console → **Functions → Registros**. La primera vez, el `deploy` también activa varias APIs de Google. Si marca un error de permisos de Eventarc, espera unos 5 minutos y vuelve a correr el `deploy`, porque los permisos tardan en propagarse.

## Volver a publicar después de un cambio en `index.js`

En Cloud Shell, desde la carpeta del repositorio:

```bash
git pull && npx firebase-tools deploy --only functions
```

## Costo

Con el volumen del portal queda dentro de lo gratuito: Cloud Functions incluye 2 millones de ejecuciones al mes (cambiar una contraseña es una ejecución), Brevo da 300 correos al día y la clave en Secret Manager cuesta centavos de dólar al mes. Si un día se pasan de 300 correos diarios, Brevo deja de enviar hasta el día siguiente (queda `error` en `correosNotificaciones`) o se puede contratar su plan de pago.


## WhatsApp: tickets y avisos directo (API de Meta)

Usa la **misma app de Meta y el mismo número del bot** (668 515 1408). Cada notificación personal de una e/l le llega por WhatsApp y por correo; si no tiene teléfono o falla, igual le llega el correo (y al revés). El ticket de su compra (con el PDF) le llega solo por correo; por WhatsApp, solo cuando el equipo aprieta el botón en BRILLO (en `enviosTickets/{folio}` el canal `whatsapp` queda en `con_boton` hasta que se manda). En `correosNotificaciones/{id}` y `enviosTickets/{folio}` queda el estado de cada canal (`whatsapp`, `correo`: `enviado`, `sin_telefono`, `sin_correo`, `no_quiere` o `error` con el detalle).

> Si una e/l contesta, su mensaje le llega al bot. Hay que ajustarlo para que la reconozca y no la trate como clienta nueva (ver el repositorio del bot).

### 1. Plantillas en Meta (WhatsApp Manager → Plantillas de mensajes → Crear)

Categoría **Utilidad**, idioma **Español (MEX)**. El texto tiene que quedar exactamente así (las `{{n}}` son las variables):

Son 13 plantillas (categoría Utilidad, español de México), todas con un botón que abre la página del portal que les toca. Sus textos, ejemplos y botones están en `functions/plantillas.js` (la fuente única): `mw_ticket` (con el PDF como documento), `mw_apartado_por_vencer`, `mw_apartado_vencido`, `mw_pago_apartado`, `mw_pieza_quitada`, `mw_pieza_regreso`, `mw_pedido_cancelado`, `mw_comision`, `mw_rango`, `mw_premio`, `mw_compra_no_confirmada`, `mw_deseo_disponible` y `mw_aviso` (todos los demás avisos).

Cada aviso de la campana se reconoce por su texto y sale con su plantilla (`plantillaDeAviso`); lo que no se reconozca sale con `mw_aviso` y el texto completo. Si cambian el texto de un aviso en el portal o en BRILLO, revisen que `functions/plantillas.test.js` siga pasando (`node --test functions/plantillas.test.js`).

### 2. Token y número

1. **Business Settings → Usuarios del sistema → Agregar** (rol Admin) → **Agregar activos**: la app y la cuenta de WhatsApp, con control total.
2. **Generar token** para esa app, sin vencimiento, con los permisos `whatsapp_business_messaging` y `whatsapp_business_management`. Cópialo; **no lo pegues en ningún chat ni archivo**.
3. En **developers.facebook.com → tu app → WhatsApp → Configuración de la API**, copia el **Identificador del número de teléfono** del 668 515 1408 (es un número largo, no el teléfono).

### 3. Publicar (Cloud Shell, como en el paso 3 de arriba)

```bash
npx firebase-tools functions:secrets:set WHATSAPP_TOKEN     # pega el token del paso 2
npx firebase-tools functions:secrets:set BREVO_API_KEY      # si no lo hiciste antes
npx firebase-tools deploy --only functions
```

`deploy` pregunta además `WHATSAPP_TELEFONO_ID` (el identificador del paso 2.3); las plantillas e idioma ya traen su valor (Enter).

### 4. Probar

1. Pon tu número y tu correo a una e/l de prueba.
2. Cóbrale una pieza en BRILLO: llega el ticket en PDF por correo. Aprieta "Enviar ticket por WhatsApp" en el ticket: le llega por WhatsApp y BRILLO dice a qué número (últimos 4 dígitos). Genera un aviso (por ejemplo, confirma un depósito de su apartado): llega por los dos.
3. Revisa `enviosTickets` y `correosNotificaciones` en Firestore. Si `whatsapp` dice `error`, el detalle dice por qué (plantilla no aprobada, token, número…).

**Costo:** Meta cobra cada mensaje de plantilla de utilidad (centavos de dólar en México, según su tabla de precios); Cloud Functions y Brevo quedan dentro de lo gratuito con el volumen de la tienda.

**Quien no quiera WhatsApp:** en su ficha, el campo `avisosWhatsapp: false` hace que solo reciba correo (el botón del ticket responde "Pidió no recibir mensajes por WhatsApp").

## Ticket por WhatsApp con botón (`enviarTicketWhatsapp`)

Función que BRILLO llama (callable, `us-central1`) con `{ folio }` cuando alguien aprieta **"Enviar ticket por WhatsApp"**:

- Solo cuentas con `users/{uid}.rol` en `staff`, `encargado` o `admin` (si no: `permission-denied`; sin sesión: `unauthenticated`).
- El folio solo puede tener letras, números, guion y guion bajo.
- La venta (`brilloVentas/{folio}`) tiene que existir, estar `completada` y ser de una e/l (con `personaId`, no Público general).
- La e/l necesita un WhatsApp válido en su ficha ("No tiene un WhatsApp válido en su ficha") y no haber pedido dejar de recibir ("Pidió no recibir mensajes por WhatsApp").
- Usa el PDF que BRILLO subió (`tickets/{folio}.pdf`) o, si no está, el de respaldo; misma plantilla `mw_ticket`, variables, documento y botón que antes salían solos.
- Guarda en `enviosTickets/{folio}`: `whatsapp: 'enviado'`, `whatsappPor` (uid), `whatsappFecha` y `whatsappVeces` (cuántas veces se mandó). Se puede volver a mandar.
- Regresa `{ ok: true, terminacion }` (los últimos 4 dígitos del número), que BRILLO muestra.

Las revisiones están en `functions/ticket-whatsapp.js` y sus pruebas en `functions/ticket-whatsapp.test.js` (`node --test functions/`). Se publica con las demás: `firebase deploy --only functions`.


## El bot de WhatsApp reconoce a las e/l

Como los tickets y avisos salen del mismo número del bot, si una e/l contesta, el bot le pregunta a `telefonoEmprendedoraLider` si ese número es de una e/l. Si sí, le responde que ese número es para avisos automáticos (con el WhatsApp de la tienda) y no la manda al reparto de clientas nuevas. La función solo contesta "sí/no" y el primer nombre, y solo a quien trae la clave compartida.

1. Inventa una clave larga (por ejemplo, 30 letras y números al azar) y guárdala en Firebase:
   `npx firebase-tools functions:secrets:set BOT_SECRET`
2. Publica (`npx firebase-tools deploy --only functions`).
3. En Cloudflare → el Worker del bot → **Settings → Variables and Secrets**:
   - Secret `MW_BOT_SECRET` = la misma clave.
   - Variable `MW_URL_CONSULTA_EL` = `https://us-central1-moonwolf-portal.cloudfunctions.net/telefonoEmprendedoraLider`
4. Pega el código nuevo del bot y dale **Deploy**.

La primera consulta arma el índice `telefonosEL` con el teléfono de cada e/l (lee a todas una sola vez); después se actualiza solo cuando cambia una persona.


## Aviso del corte de caja a Celia

Cuando BRILLO cierra una caja, `avisoCorteCaja` cuenta los tickets (`enviosTickets`) y las notificaciones de la página (`correosNotificaciones`) que salieron ese día (WhatsApp y correo) y se lo manda al bot, que se lo reenvía a Celia por WhatsApp. Usa la misma clave `BOT_SECRET`; la dirección del bot está en `MW_URL_AVISO_BOT` (ya trae el valor correcto). Si el bot no contesta, el corte se cierra igual.
