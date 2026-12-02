# Vaivén · Mensajes que van y vienen

### 🔗 Demo en vivo: **[vaiven.giomaru.workers.dev](https://vaiven.giomaru.workers.dev)**

> Crea una cuenta con tu correo (te llega un enlace para confirmarla) y busca a alguien por su @usuario exacto. Para probar el chat en tiempo real, abre la demo con dos cuentas en dos navegadores.

![Pantalla de entrada de Vaivén](docs/entrada.png)

Aplicación web de **mensajería instantánea 1 a 1**: creas tu cuenta, encuentras personas por su @usuario y conversas en tiempo real, con respuestas citadas y emojis. Sin números de teléfono.

**Tecnologías:** React 19 · TypeScript · Vite · Supabase (Auth, PostgreSQL con RLS, Realtime, Storage, Edge Functions) · Resend (correo) · Cloudflare Workers · Vitest

Proyecto de portafolio de **[Giomar Ramirez](https://github.com/Giomaru)**.

## Funcionalidades

- **Portada pública** que presenta la app, y **Términos de uso** y **Política de privacidad** que se aceptan al registrarse.
- **Registro en 2 pasos** con correo y contraseña, nombre, @usuario (con comprobación de disponibilidad en vivo) y fecha de nacimiento. **Edad mínima: 14 años**, validada en el navegador y en la base de datos.
- **Confirmación por correo** (plantillas en español con la marca) antes de poder entrar.
- **Inicio de sesión con correo o con @usuario** (con o sin @). Una función Edge busca el correo en el servidor: el navegador nunca lo ve, la respuesta es igual exista o no el usuario y hay límite de intentos.
- **Recuperación de contraseña** por correo.
- **Buscador como WhatsApp**: filtra tus chats y contactos por apodo, nombre o @usuario; a personas nuevas solo se las encuentra con su **@usuario exacto** (nadie puede recorrer la lista de usuarios). Antes de escribirle, ves su perfil.
- **Solicitudes de mensaje**: si alguien que no está en tus contactos te escribe por primera vez, llega a "Solicitudes" y decides si **Aceptar, Eliminar o Bloquear** (no sabe si lo viste hasta que aceptas).
- **Contactos con apodo**: tu lista privada; el apodo solo lo ves tú y reemplaza su nombre en tus chats.
- **Eliminar chat** (solo para ti) y **bloquear / desbloquear**: quien está bloqueado no puede escribirte, encontrarte ni ver tu estado.
- **Notificaciones del navegador** y **sonido a elección** (campanita, gota, burbuja…) con volumen, contador de no leídos en la pestaña y **silenciar** chats por persona (no suenan ni avisan, pero siguen llegando).
- **Mensajes en tiempo real**: llegan sin recargar la página.
- **"Escribiendo…" en tiempo real** con el color del estado de la persona, en la barra del chat, en la lista de chats y como burbuja animada; viaja por un canal privado de Realtime que solo pueden usar las dos personas del chat (y no si hay un bloqueo).
- **Visto en tiempo real** con un punto en cada mensaje: plomo = enviando, amarillo = enviado, verde = visto.
- **Imágenes y galerías** en el chat (botón, o pegar con Ctrl+V): hasta 10 a la vez, cada una se puede **recortar** (original, cuadrada, 4:3, 3:4, 16:9) antes de enviar, con texto opcional; se muestran juntas como galería y se ven en grande, completas, con zoom (rueda, botones, doble clic o pellizco) y pasando de una a otra. La foto de perfil también se abre en grande desde el perfil. Se convierten a WebP en el navegador y se guardan en un bucket **privado** que solo ven las dos personas del chat.
- **Reenviar** un mensaje (texto o imagen) a hasta 5 chats; llega marcado como "Reenviado".
- **Responder citando** un mensaje (al tocar la cita, salta al original).
- **Emojis** por categorías, sin librerías externas. Si mandas solo 1 a 3 emojis se ven 4 veces más grandes y sin burbuja; dentro de un texto, al doble.
- **Envío instantáneo** con reintento si falla la red, sin duplicar mensajes.
- **No leídos** por conversación y lista de chats ordenada por actividad.
- **Perfil completo**: foto y **portada** con **editor de recorte** (arrastrar, acercar con rueda, barra o pellizco), convertidas a WebP en el navegador; al tocar la foto se vuelve a abrir el recorte con el original. **Descripción** (se ve en la barra del chat y en el perfil), **pasatiempos** y **géneros musicales** para elegir de una lista (sin texto libre que se pueda usar para insultar).
- **Filtro de malas palabras** en nombre, @usuario y descripción, aplicado en la base de datos: detecta mayúsculas, tildes, números en lugar de letras (put4), letras repetidas o separadas (p u t a) y frases pegadas, sin bloquear palabras normales como "computadora" o "disputa".
- **Estado en línea** con Realtime Presence en un canal privado: **verde** = disponible, **rojo** = ocupado, **amarillo** = ausente (se elige en el menú, o aparece solo al dejar la pestaña en segundo plano o tras 5 minutos sin usarla) y **plomo** = desconectado, con "últ. vez hoy a las…". Cada persona puede ocultar su estado.
- **Tema claro y oscuro** con la identidad visual de la marca, y diseño adaptable a celular (con barra de íconos abajo), tablet y PC.

## Cómo está construido

```
Navegador (React)  ──lee──▶  Tablas públicas protegidas por RLS
        │                       profiles · conversations · messages · conversation_reads
        └──escribe──▶  Funciones SQL (RPC) que validan cada dato
                          open_conversation · send_message · mark_read · search_profiles…
Supabase Realtime ──▶ avisa al instante de mensajes nuevos (respetando RLS)
```

Decisiones de seguridad:

- **La fecha de nacimiento es privada**: vive en un esquema sin acceso desde la API. Un *trigger* la valida al crear la cuenta y la **borra de los metadatos**, para que no viaje en el token de sesión.
- **El navegador no escribe directamente** en mensajes ni conversaciones: todo pasa por funciones `SECURITY DEFINER` que comprueban que eres participante, validan el texto y aplican un **límite anti-spam** de 30 mensajes por minuto.
- **Idempotencia**: cada mensaje lleva un `client_nonce`; reenviarlo (doble clic, red lenta) devuelve el mismo mensaje en vez de duplicarlo.
- **Fotos de perfil**: cada persona solo puede subir, cambiar o borrar archivos en su propia carpeta.
- De su perfil, cada quien solo puede editar nombre, biografía, fotos, gustos y si muestra su estado; el @usuario y la "última vez" no se pueden tocar desde el navegador.
- **Originales privados**: la imagen completa se guarda en un bucket privado (solo su dueño la ve) para volver a recortarla; lo que quedó fuera del recorte nunca es público.
- **Pasatiempos y géneros** solo aceptan opciones de una lista fija, máximo 8 de cada uno.
- **Presencia** en un canal privado de Realtime: solo personas con sesión pueden ver quién está en línea, y por ese canal no se pueden enviar mensajes.

## Pruebas

- **20 pruebas de lógica** (`npm test`): edad y límite del calendario (incluido el 29 de febrero), @usuario, contraseña, mensajes de error, cálculos del recorte, textos de "última vez" y detección de emojis.
- **61 pruebas de integración** contra un Supabase local real (`npm run test:db`), con tres personas que confirman su correo en una bandeja local (Mailpit): registro y edad mínima, inicio de sesión con @usuario, privacidad de la fecha, permisos de perfil, una sola conversación por pareja, que una tercera persona no pueda leer ni escribir en un chat ajeno, idempotencia, respuestas, no leídos, límite anti-spam, **tiempo real**, búsqueda exacta, pasatiempos y géneros, **filtro de malas palabras**, **en línea / última vez**, **vistos en tiempo real**, **imágenes privadas del chat**, reenvíos, galerías, límites de nombre y @usuario, **solicitudes, eliminar chat, bloqueos y contactos con apodo**, originales privados y permisos de fotos.

## Ejecutar en local

Requiere Node.js 22+ y Docker Desktop.

```bash
npm install
npx supabase start          # Supabase local con la misma base
cp .env.example .env.local  # pon la URL y la clave publicable que muestra el comando anterior
npm run dev                 # http://127.0.0.1:5190
npm test && npm run test:db
```

La base completa está en [`supabase/migrations/`](supabase/migrations/): 10 migraciones SQL, de la base (perfiles, chats y mensajes con RLS) a vistos, imágenes, contactos, bloqueos, "escribiendo…" y silenciar.

## Publicar

Se publica como sitio estático en **Cloudflare Workers** (`wrangler.jsonc`):

```bash
npx wrangler login
npm run deploy
```

## Alcance

Proyecto de portafolio con una demo pública de prueba: no tiene cifrado de extremo a extremo, grupos, audios ni videos, y las notificaciones funcionan mientras la página está abierta. Los datos de las pruebas automáticas son ficticios.
