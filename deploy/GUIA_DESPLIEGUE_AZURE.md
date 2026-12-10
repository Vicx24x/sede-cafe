# Guía de despliegue de Sede Café en Azure y uso desde el celular

Esta guía deja el sistema de inventario y pedidos internos de Sede Café funcionando en una máquina virtual de Azure, con HTTPS, y listo para instalarse en el celular como app. Está escrita para seguirse en orden; en cada paso viene qué hacer, los comandos exactos y cómo comprobar que salió bien antes de pasar al siguiente.

## Cómo queda armado

La aplicación es un monolito: un solo proceso de Node.js con Express atiende la API (todo lo que empieza con `/api`) y además entrega la interfaz de React ya compilada. En la misma máquina virtual vive PostgreSQL, donde se guardan productos, categorías, pedidos, usuarios y la bitácora de estados. Delante de todo va Nginx, que recibe las visitas de internet por los puertos 80 y 443, maneja el certificado HTTPS y le pasa el tráfico a Node en el puerto 3000, que nunca queda expuesto. El inicio de sesión sigue a cargo de Firebase Authentication: el celular obtiene un token de Firebase y el servidor lo verifica antes de responder cualquier petición.

```
Celular o navegador ──HTTPS──▶ Nginx :443 ──▶ Node + Express :3000 ──▶ PostgreSQL :5432
                                └──────────── VM Ubuntu 24.04 en Azure ────────────┘
        └── inicio de sesión ──▶ Firebase Authentication (Google)
```

Para el celular no hay que publicar nada en tiendas. La interfaz ya era responsiva y ahora además es una PWA (Progressive Web App): desde Chrome en Android o Safari en iPhone se instala con su propio ícono y se abre a pantalla completa, como una app.

## Qué se cambió en el proyecto y por qué

El zip que salió de Google AI Studio funcionaba dentro de AI Studio porque esa plataforma usa Bun, inyecta sola las variables de la base de datos y tiene su propia forma de arrancar el servidor. Fuera de ahí había cuatro cosas que habrían impedido que el sistema arrancara en la VM, y todas ya quedaron corregidas en esta versión.

La primera es que `npm install` fallaba con un error `ERESOLVE`: el `package.json` pedía esbuild 0.25 y Vite 8 necesita la 0.27 o superior. Ningún script usaba esbuild directamente, así que se quitó, y se agregó un `package-lock.json` para que `npm ci` instale exactamente las mismas versiones que ya se probaron. La segunda es que `npm start` ejecutaba `node server.ts`, que truena con `SyntaxError: ... does not provide an export named 'DecodedIdToken'` porque Node no sabe quitar los imports de tipos de TypeScript; ahora `npm start` usa `tsx`, el mismo que ya usaba `npm run dev`. La tercera, y la más difícil de detectar, es que el código cargaba el archivo `.env` después de crear la conexión a PostgreSQL (por el orden en que se evalúan los imports), así que en la VM se habría intentado conectar sin usuario, sin contraseña y sin base de datos; ahora `.env` se carga antes que todo lo demás. La cuarta está en Nginx: los nombres DNS de Azure son largos y con la configuración por defecto Nginx se niega a arrancar con el error `could not build server_names_hash`; el archivo de Nginx incluido ya trae el ajuste.

Además se hicieron estos cambios de configuración. El correo del administrador inicial estaba fijo en el código, así que solo esa cuenta podía entrar como Almacén en una base de datos nueva; ahora se define en `.env` con `ADMIN_EMAILS`, y esos correos siempre entran con perfil de Almacén, aunque su cuenta se haya creado antes. La conexión a la base de datos acepta puerto y SSL opcionales, `npm run db:push` crea las tablas desde `src/db/schema.ts`, y el servidor tiene una ruta `/api/health` para comprobar en un segundo que Node y PostgreSQL responden. También puede escuchar solo en `127.0.0.1` (variable `HOST`) para que únicamente Nginx llegue al puerto 3000, y manda los archivos con encabezados de caché adecuados para que en datos móviles cargue rápido.

Para el celular se agregó el manifiesto de la app, los íconos (incluido el de iPhone), un service worker que permite instalarla y muestra una pantalla de "Sin conexión" cuando no hay internet (nunca guarda datos de la API, así que inventario y pedidos siempre están al día), las etiquetas para iOS, una corrección para que el iPhone no haga zoom cada vez que tocas un campo de texto, avisos que ocupan el ancho de la pantalla en teléfono y un menú lateral que ya no se corta detrás de la barra del navegador.

Por último, la carpeta `deploy/` trae la configuración de Nginx, el servicio de systemd que mantiene la app encendida y un script para actualizar la VM con un solo comando. También se actualizaron `.env.example` y `README.md`, y se agregó `.gitattributes` para que esos archivos conserven el formato de línea de Linux aunque los edites en Windows.

Todo esto se probó con las mismas versiones que instalará la VM (Ubuntu 24.04, PostgreSQL 16 y Nginx 1.24): instalación limpia con `npm ci`, creación de tablas en una base vacía, compilación y servidor en modo producción detrás de Nginx. También se probó el flujo completo de datos (catálogo base, pedido de un empleado, paso a En proceso, Atendido con descuento de existencias, bitácora con tres movimientos y bloqueo de un pedido ya atendido) y la PWA en un Android emulado (instalable, service worker activo y pantalla sin conexión). Lo único que no se pudo probar fuera de la VM es el inicio de sesión real con Firebase, que se revisa en el paso 10.

## Paso 1. Aceptar la versión nueva en GitHub

La versión nueva ya está en tu repositorio [Vicx24x/sede-cafe](https://github.com/Vicx24x/sede-cafe) como pull request, en la rama `version-azure-movil`. Para pasarla a `main`, entra a la pestaña **Pull requests**, abre "Versión nueva: despliegue en Azure y app para celular", da clic en **Merge pull request** y luego en **Confirm merge**.

Con eso, `main` queda solo con la versión nueva. La versión anterior (carpetas `backend/` y `frontend/`, con PM2) no se pierde: sigue en el historial de commits.

Si tú o tu equipo tienen el repositorio clonado en su computadora, actualícenlo con `git pull` después del merge. El archivo `.env` nunca se sube: está ignorado a propósito porque lleva contraseñas.

## Paso 2. Crear la máquina virtual en Azure

Entra a portal.azure.com con tu cuenta de Azure for Students, abre **Máquinas virtuales**, elige **Crear → Máquina virtual de Azure** y llena la pestaña **Aspectos básicos** así:

| Campo | Valor |
| --- | --- |
| Suscripción | Azure for Students |
| Grupo de recursos | Crear nuevo: `rg-sede-cafe` |
| Nombre de la máquina virtual | `vm-sede-cafe` |
| Región | La más cercana que te permita crearla (por ejemplo Mexico Central o South Central US) |
| Imagen | Ubuntu Server 24.04 LTS – x64 Gen2 |
| Tamaño | Standard_B1s (1 vCPU, 1 GiB); suele entrar en las 750 horas gratis al mes de Azure for Students |
| Tipo de autenticación | Contraseña |
| Nombre de usuario | `azureuser` |
| Puertos de entrada públicos | Permitir los puertos seleccionados: HTTP (80), HTTPS (443) y SSH (22) |

Lo demás puede quedarse como viene. Da clic en **Revisar y crear** y luego en **Crear**. Si te sobra crédito y prefieres que todo vaya más holgado, Standard_B2s (2 vCPU, 4 GiB) funciona igual con los mismos pasos, pero ya no es gratis.

Cuando termine, entra al recurso de la VM. En **Información general**, junto a **Nombre DNS**, dice "No configurado": da clic ahí, escribe una etiqueta en minúsculas (por ejemplo `sedecafe-isaac`) en **Etiqueta de nombre DNS** y guarda. Tu dirección quedará como `sedecafe-isaac.mexicocentral.cloudapp.azure.com` (la parte de en medio es tu región). Cópiala completa: en el resto de la guía aparece como **TU_DOMINIO**.

Si ya tenían una VM con la versión anterior, lo más limpio es crear una nueva con esta guía: la anterior usaba PM2 y otra base de datos, y mezclarlas da conflictos. La VM vieja se puede apagar o eliminar desde el portal cuando ya no la necesiten.

## Paso 3. Autorizar el dominio en Firebase

Entrar con correo y contraseña funciona desde cualquier dominio, pero el botón **Continuar con Google** solo funciona en los dominios que estén en la lista de Firebase; si falta, aparece el error `auth/unauthorized-domain`. Tienes dos caminos.

**Opción A: usar el proyecto de Firebase que creó AI Studio** (`advance-effect-183d0`). La persona dueña de la cuenta con la que se creó la app en AI Studio entra a console.firebase.google.com, abre ese proyecto, va a **Authentication → Configuración → Dominios autorizados**, da clic en **Agregar dominio** y pega TU_DOMINIO. En la pestaña **Método de acceso** confirma que estén habilitados **Correo electrónico/contraseña** y **Google**. Con esta opción no cambias código. Hay reportes de proyectos creados por AI Studio que no dejan editar los dominios por permisos; si les pasa, o si nadie del equipo tiene acceso a esa cuenta, usa la opción B.

**Opción B: crear su propio proyecto de Firebase** (gratis, unos 15 minutos). En console.firebase.google.com crea un proyecto (por ejemplo `sede-cafe-upiicsa`; Google Analytics no hace falta). En **Authentication** da clic en **Comenzar** y en **Método de acceso** habilita **Correo electrónico/contraseña** y **Google** (este último te pide un correo de asistencia). En **Authentication → Configuración → Dominios autorizados** agrega TU_DOMINIO; agrega también `localhost` si quieren probar el inicio con Google en su computadora, porque los proyectos nuevos ya no lo incluyen. Luego ve a **Configuración del proyecto** (el engrane), sección **Tus apps**, da clic en el ícono web `</>`, registra la app como "Sede Café Web" (sin Hosting) y copia los valores del objeto `firebaseConfig` que te muestra. Abre `firebase-applet-config.json` en el repositorio y deja solo estos seis campos con tus valores:

```json
{
  "apiKey": "AIza...",
  "authDomain": "sede-cafe-upiicsa.firebaseapp.com",
  "projectId": "sede-cafe-upiicsa",
  "storageBucket": "sede-cafe-upiicsa.firebasestorage.app",
  "messagingSenderId": "123456789012",
  "appId": "1:123456789012:web:abc123def456"
}
```

Los demás campos que traía (`firestoreDatabaseId`, `oAuthClientId`, `recaptchaSiteKey`, `measurementId`) ya no se usan. Guarda, haz commit y push. Con un proyecto nuevo, cada persona vuelve a crear su cuenta, lo cual no importa porque la base de datos de la VM también empieza vacía.

## Paso 4. Conectarte a la VM e instalar lo necesario

Desde PowerShell en Windows (o la Terminal en Mac) entra a la VM. La primera vez te pregunta si confías en el servidor: escribe `yes` y luego tu contraseña.

```bash
ssh azureuser@TU_DOMINIO
```

Actualiza el sistema. Si aparece una pantalla morada preguntando qué servicios reiniciar, solo presiona Enter.

```bash
sudo apt update && sudo apt upgrade -y
```

La B1s tiene 1 GB de RAM; con 2 GB de memoria de intercambio (swap) la instalación y la compilación no se quedan sin memoria:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
free -h
```

Instala Node.js 24 LTS. Las librerías de Firebase del proyecto piden Node 24.12 o más nuevo, por eso no conviene la versión que trae Ubuntu.

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
node -v
which npm
```

`node -v` debe mostrar `v24.` seguido de la versión y `which npm` debe mostrar `/usr/bin/npm`. Ahora instala PostgreSQL, Nginx, Git y Certbot (el programa que saca el certificado HTTPS):

```bash
sudo apt install -y postgresql nginx git certbot python3-certbot-nginx
```

## Paso 5. Crear la base de datos

Crea un usuario y una base de datos para la app. Cambia la contraseña por una tuya, solo con letras y números (sin `$`, `#`, comillas ni espacios), y guárdala porque va en el `.env`.

```bash
sudo -u postgres psql -c "CREATE USER sedecafe WITH PASSWORD 'TuContrasenaSegura2026';"
sudo -u postgres psql -c "CREATE DATABASE sedecafe OWNER sedecafe;"
```

Si ves el aviso `could not change directory to "/home/azureuser"`, ignóralo; no afecta.

## Paso 6. Descargar el proyecto y prepararlo

Clona el repositorio en una carpeta llamada `sede-cafe` (el servicio del paso 7 la busca con ese nombre):

```bash
cd ~
git clone https://github.com/Vicx24x/sede-cafe.git sede-cafe
cd sede-cafe
```

El repositorio es público, así que no te pide usuario ni contraseña.

Crea el archivo de configuración a partir del ejemplo y edítalo:

```bash
cp .env.example .env
nano .env
```

Cambia `SQL_PASSWORD` por la contraseña del paso 5 y pon en `ADMIN_EMAILS` tu correo y los de quienes vayan a manejar el almacén, separados por coma. Lo demás ya viene listo para la VM. Guarda con Ctrl+O, Enter y sal con Ctrl+X. Después instala las dependencias, crea las tablas y compila la interfaz:

```bash
npm ci
npm run db:push
npm run build
```

`npm run db:push` muestra los `CREATE TABLE` de las seis tablas y termina con `[✓] Changes applied`. Si en lugar de eso dice `password authentication failed`, la contraseña del `.env` no coincide con la del paso 5.

## Paso 7. Dejar la app corriendo como servicio

El archivo `deploy/sede-cafe.service` hace que Linux mantenga la app encendida, la reinicie si falla y la levante sola cuando la VM se reinicia:

```bash
sudo cp deploy/sede-cafe.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now sede-cafe
systemctl status sede-cafe --no-pager
curl http://127.0.0.1:3000/api/health
```

El estado debe decir `active (running)` y la última línea debe responder `{"ok":true,"db":"ok","env":"production"}`. Si tu usuario no es `azureuser` o clonaste en otra carpeta, corrige `User` y `WorkingDirectory` con `sudo nano /etc/systemd/system/sede-cafe.service` y luego ejecuta `sudo systemctl daemon-reload && sudo systemctl restart sede-cafe`. Los mensajes del servidor se ven con `journalctl -u sede-cafe -n 50 --no-pager`.

## Paso 8. Configurar Nginx

Copia la configuración, pon tu dominio (cambia el de ejemplo del segundo comando por el tuyo), actívala y desactiva el sitio de bienvenida que trae Nginx:

```bash
sudo cp deploy/nginx-sede-cafe.conf /etc/nginx/sites-available/sede-cafe
sudo sed -i 's/TU_DOMINIO/sedecafe-isaac.mexicocentral.cloudapp.azure.com/' /etc/nginx/sites-available/sede-cafe
sudo ln -s /etc/nginx/sites-available/sede-cafe /etc/nginx/sites-enabled/
sudo rm /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

`sudo nginx -t` debe decir `syntax is ok` y `test is successful`. Abre `http://TU_DOMINIO` en el navegador de tu computadora: debe aparecer la pantalla de inicio de sesión de Sede Café.

## Paso 9. Activar HTTPS

Sin HTTPS el navegador marca el sitio como "No seguro" y Android no permite instalar la app. Certbot saca un certificado gratuito de Let's Encrypt, ajusta Nginx y deja programada la renovación automática:

```bash
sudo certbot --nginx -d TU_DOMINIO --redirect --agree-tos -m tu_correo@gmail.com -n
sudo certbot renew --dry-run
```

Al terminar, `https://TU_DOMINIO` abre con candado y `http://` redirige solo a `https://`.

**Si Certbot responde `too many certificates already issued`:** Let's Encrypt cuenta todos los nombres `*.cloudapp.azure.com` de todos los usuarios de Azure dentro de un mismo límite semanal, así que a veces lo rechaza aunque tú no hayas pedido ninguno. La salida más rápida es un subdominio gratuito de DuckDNS, que Let's Encrypt trata por separado. Entra a duckdns.org con tu cuenta de GitHub o Google, crea un subdominio (por ejemplo `sedecafe-isaac`) y en **current ip** pon la IP pública de tu VM (aparece en **Información general** del portal). Luego cambia el `server_name` de Nginx por el nuevo nombre, recarga Nginx y vuelve a correr Certbot con ese nombre:

```bash
sudo sed -i 's/server_name .*;/server_name sedecafe-isaac.duckdns.org;/' /etc/nginx/sites-available/sede-cafe
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d sedecafe-isaac.duckdns.org --redirect --agree-tos -m tu_correo@gmail.com -n
```

Agrega también `sedecafe-isaac.duckdns.org` a los dominios autorizados de Firebase (paso 3) y usa esa dirección desde entonces.

## Paso 10. Probar desde el celular e instalar la app

Abre `https://TU_DOMINIO` en el celular. Crea una cuenta con correo y contraseña; Firebase manda un correo de verificación (revisa también spam) y, después de abrir el enlace, regresa a la app y toca **Ya verifiqué mi correo**. Quien tenga un correo de `ADMIN_EMAILS` entra directo con perfil de Almacén. Si el inventario está vacío, en **Inventario Maestro** usa **Cargar catálogo base de Sede Café** para tener productos de prueba.

Para instalarla en Android, en Chrome abre el menú ⋮ y elige **Instalar app** (o **Agregar a la pantalla principal**). En iPhone, en Safari toca **Compartir** y luego **Agregar a inicio**. Aparece el ícono de la taza y la app abre a pantalla completa, sin la barra del navegador. En el iPhone, si al usar **Continuar con Google** desde la app instalada no regresa a la app, entra con correo y contraseña, que funciona igual en todas partes.

Una prueba completa para la presentación: un empleado elige insumos y toca **Enviar solicitud al almacén**; en la cuenta de Almacén, en **Bandeja de Pedidos**, se abre el pedido, se elige **Marcar En proceso**, se escribe el motivo (es obligatorio porque queda en la bitácora) y se confirma; después se repite con **Atender y descontar** y **Confirmar atención y descontar stock**. Las existencias bajan y el detalle del pedido muestra la bitácora con cada cambio de estado y quién lo hizo.

## Paso 11. Cómo actualizar después de hacer cambios

Haz tus cambios en tu computadora, súbelos con `git push` y en la VM ejecuta:

```bash
cd ~/sede-cafe
bash deploy/actualizar.sh
```

El script descarga los cambios, reinstala dependencias, recompila la interfaz, reinicia el servicio y comprueba `/api/health`. Si modificaste `src/db/schema.ts`, ejecuta además `npm run db:push`. En los celulares, los cambios aparecen al cerrar y volver a abrir la app.

## Si algo falla

| Lo que ves | Causa probable | Qué hacer |
| --- | --- | --- |
| `502 Bad Gateway` | La app de Node no está corriendo | `systemctl status sede-cafe` y `journalctl -u sede-cafe -n 50 --no-pager` para ver el error |
| `/api/health` responde `"db":"error"` | PostgreSQL apagado o contraseña distinta en `.env` | `sudo systemctl status postgresql`; corrige `.env` y `sudo systemctl restart sede-cafe` |
| `auth/unauthorized-domain` al usar Google | El dominio no está autorizado en Firebase | Paso 3 |
| "El inicio con correo y contraseña aún no está habilitado" | El proveedor está apagado en Firebase | Habilítalo en Authentication → Método de acceso |
| A todos les sale "Sesión inválida o expirada" | Cambiaste de proyecto de Firebase y la VM sigue con la configuración anterior | `bash deploy/actualizar.sh` para recompilar con el `firebase-applet-config.json` nuevo |
| Android no ofrece "Instalar app" | El sitio está en `http://` | Termina el paso 9 y recarga la página |
| `npm ci` termina con `Killed` | Se acabó la memoria | Revisa que el swap esté activo con `free -h` (paso 4) |
| Certbot marca `Timeout` o `Connection refused` | El puerto 80 está cerrado o Nginx no responde | Revisa las reglas de entrada de la VM en el portal (Redes) y `sudo nginx -t` |
| `could not build server_names_hash` | Una configuración de Nginx sin el ajuste para nombres largos | Usa el archivo de `deploy/`, que ya trae `server_names_hash_bucket_size 128;` |

## Comandos útiles

| Para | Comando |
| --- | --- |
| Ver si la app está corriendo | `systemctl status sede-cafe --no-pager` |
| Reiniciar la app | `sudo systemctl restart sede-cafe` |
| Ver los últimos mensajes del servidor | `journalctl -u sede-cafe -n 100 --no-pager` |
| Revisar la configuración de Nginx | `sudo nginx -t` |
| Entrar a la base de datos | `psql -h 127.0.0.1 -U sedecafe -d sedecafe` |
| Respaldar la base de datos | `pg_dump -h 127.0.0.1 -U sedecafe sedecafe > respaldo_$(date +%F).sql` |
| Comprobar servidor y base de datos | `curl http://127.0.0.1:3000/api/health` |

Para la entrega de Cómputo en la Nube sirven como evidencia las capturas de la VM en el portal, las reglas de entrada, la salida de `systemctl status sede-cafe`, la respuesta de `/api/health`, el candado de HTTPS y la app instalada en el celular.

## Opcional: un APK para Android

Si además piden un archivo instalable para Android, la versión PWA ya cumple lo que pide PWABuilder (pwabuilder.com): con la dirección HTTPS genera un paquete de Android que abre esta misma app. Para que abra sin barra de direcciones hay que publicar un archivo `assetlinks.json` en el servidor; es un ajuste pequeño que se puede agregar si lo necesitan.
