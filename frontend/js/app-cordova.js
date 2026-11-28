// Récupération de l'URL du serveur depuis oauth.js
// Ne pas écraser si déjà défini dynamiquement (dev local vs serveur machine)
if (typeof url === "undefined" || !url) {
    var url = "https://api.monprofx.fr";
}

document.addEventListener("deviceready", init, false);

function init() {
    console.log("Device is ready !");
}

function setOptions(srcType) {
    var options = {
        // Some common settings are 20, 50, and 100
        quality: 50,
        destinationType: Camera.DestinationType.FILE_URI,
        // In this app, dynamically set the picture source, Camera or photo gallery
        sourceType: srcType,
        encodingType: Camera.EncodingType.JPEG,
        mediaType: Camera.MediaType.PICTURE,
        allowEdit: false,
        correctOrientation: true  // Corrects Android orientation quirks
    }
    return options;
}

function openCamera(selection) {
    // Sur navigateur web, utiliser l'input file pour album
    if (selection == "album" && typeof navigator.camera === 'undefined') {
        document.getElementById('fileInput').click();
        return;
    }

    if (selection == "album") {
        var srcType = Camera.PictureSourceType.SAVEDPHOTOALBUM;
    } else if (selection == "camera") {
        var srcType = Camera.PictureSourceType.CAMERA;
    } else {
        return;
    }

    var options = setOptions(srcType);

    navigator.camera.getPicture(
        function (imageURI) {
            resolveLocalFileSystemURL(imageURI, function (fileEntry) {
                // fileEntry is usable for uploading without holding image in memory...
                fileEntry.file(function (file) {
                    var reader = new FileReader();

                    reader.onloadend = function () {
                        displayImage(this.result);
                    }

                    reader.readAsDataURL(file);
                }, cameraError);
            }, cameraError);
        }, cameraError, options);
}

function handleFileSelect(event) {
    const file = event.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
        showError("Veuillez sélectionner un fichier image valide.");
        return;
    }

    const reader = new FileReader();
    reader.onload = function(e) {
        displayImage(e.target.result);
    };
    reader.readAsDataURL(file);
}

function cameraError(error) {
    console.debug("Unable to obtain picture: " + error, "app");

}

function displayImage(imgUri) {
    if (imgUri) {
        initCropper(imgUri);
    } else {
        const stage = document.getElementById('cropperStage');
        const controls = document.getElementById('cropperControls');
        const noMsg = document.getElementById('noImageMessage');
        if (stage) stage.style.display = 'none';
        if (controls) controls.style.display = 'none';
        if (noMsg) noMsg.style.display = 'block';
    }
}

// ----------------------------------------------------------------------------
// Recadreur circulaire
// L'utilisateur déplace/zoome l'image dans un cercle ; on enregistre exactement
// le carré cadré. Affiché ensuite en cercle (object-fit: cover), le rendu final
// correspond précisément à l'aperçu.
// ----------------------------------------------------------------------------
var cropper = {
    img: null,
    natW: 0, natH: 0,
    baseScale: 1,   // échelle "cover" (l'image remplit la scène)
    scale: 1,       // multiplicateur de zoom appliqué par l'utilisateur (>= 1)
    minScale: 1,
    maxScale: 4,
    x: 0, y: 0,     // position du coin haut-gauche de l'image dans la scène (px)
    stageSize: 0,
    dragging: false,
    startX: 0, startY: 0,
    loaded: false
};

function initCropper(dataUrl) {
    const stage = document.getElementById('cropperStage');
    const controls = document.getElementById('cropperControls');
    const noMsg = document.getElementById('noImageMessage');
    if (!stage) return;

    const img = new Image();
    img.onload = function () {
        // Afficher la scène avant de mesurer (getBoundingClientRect = 0 si display:none)
        stage.style.display = 'block';
        if (controls) controls.style.display = 'block';
        if (noMsg) noMsg.style.display = 'none';

        const size = stage.clientWidth || 300;
        stage.style.height = size + 'px';

        cropper.img = img;
        cropper.natW = img.naturalWidth;
        cropper.natH = img.naturalHeight;
        cropper.stageSize = size;
        cropper.baseScale = Math.max(size / img.naturalWidth, size / img.naturalHeight);
        cropper.scale = 1;
        cropper.loaded = true;

        // Centrer l'image
        const ds = cropper.baseScale;
        cropper.x = (size - img.naturalWidth * ds) / 2;
        cropper.y = (size - img.naturalHeight * ds) / 2;

        const el = document.getElementById('cropperImg');
        el.src = dataUrl;
        el.style.width = img.naturalWidth + 'px';
        el.style.height = img.naturalHeight + 'px';

        const zr = document.getElementById('zoomRange');
        if (zr) zr.value = 1;

        bindCropperEvents();
        renderCropper();
    };
    img.src = dataUrl;
}

function clampCropper() {
    const size = cropper.stageSize;
    const ds = cropper.baseScale * cropper.scale;
    const dispW = cropper.natW * ds;
    const dispH = cropper.natH * ds;
    // L'image doit toujours couvrir toute la scène (pas de zone vide)
    cropper.x = Math.min(0, Math.max(size - dispW, cropper.x));
    cropper.y = Math.min(0, Math.max(size - dispH, cropper.y));
}

function renderCropper() {
    if (!cropper.loaded) return;
    clampCropper();
    const el = document.getElementById('cropperImg');
    if (!el) return;
    const ds = cropper.baseScale * cropper.scale;
    el.style.transform = 'translate(' + cropper.x + 'px,' + cropper.y + 'px) scale(' + ds + ')';
}

function setCropperZoom(newScale, cx, cy) {
    newScale = Math.max(cropper.minScale, Math.min(cropper.maxScale, newScale));
    if (typeof cx !== 'number') cx = cropper.stageSize / 2;
    if (typeof cy !== 'number') cy = cropper.stageSize / 2;

    const oldDS = cropper.baseScale * cropper.scale;
    const newDS = cropper.baseScale * newScale;
    // Garder le point sous (cx, cy) fixe pendant le zoom
    cropper.x = cx - (cx - cropper.x) * (newDS / oldDS);
    cropper.y = cy - (cy - cropper.y) * (newDS / oldDS);
    cropper.scale = newScale;
    renderCropper();
}

function bindCropperEvents() {
    const stage = document.getElementById('cropperStage');
    if (!stage || stage._cropperBound) return;
    stage._cropperBound = true;

    const pointers = {};
    let pinchStartDist = 0;
    let pinchStartScale = 1;

    function syncZoomRange() {
        const zr = document.getElementById('zoomRange');
        if (zr) zr.value = cropper.scale;
    }

    stage.addEventListener('pointerdown', function (e) {
        stage.setPointerCapture(e.pointerId);
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        const ids = Object.keys(pointers);
        if (ids.length === 1) {
            cropper.dragging = true;
            cropper.startX = e.clientX;
            cropper.startY = e.clientY;
            stage.style.cursor = 'grabbing';
        } else if (ids.length === 2) {
            cropper.dragging = false;
            const pts = Object.values(pointers);
            pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            pinchStartScale = cropper.scale;
        }
    });

    stage.addEventListener('pointermove', function (e) {
        if (!pointers[e.pointerId]) return;
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        const ids = Object.keys(pointers);

        if (ids.length === 2) {
            const pts = Object.values(pointers);
            const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            if (pinchStartDist > 0) {
                const rect = stage.getBoundingClientRect();
                const midX = (pts[0].x + pts[1].x) / 2 - rect.left;
                const midY = (pts[0].y + pts[1].y) / 2 - rect.top;
                setCropperZoom(pinchStartScale * (dist / pinchStartDist), midX, midY);
                syncZoomRange();
            }
            return;
        }

        if (cropper.dragging) {
            const dx = e.clientX - cropper.startX;
            const dy = e.clientY - cropper.startY;
            cropper.startX = e.clientX;
            cropper.startY = e.clientY;
            cropper.x += dx;
            cropper.y += dy;
            renderCropper();
        }
    });

    function endPointer(e) {
        delete pointers[e.pointerId];
        if (Object.keys(pointers).length < 2) pinchStartDist = 0;
        if (Object.keys(pointers).length === 0) {
            cropper.dragging = false;
            stage.style.cursor = 'grab';
        }
    }
    stage.addEventListener('pointerup', endPointer);
    stage.addEventListener('pointercancel', endPointer);

    stage.addEventListener('wheel', function (e) {
        e.preventDefault();
        const rect = stage.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
        setCropperZoom(cropper.scale * factor, cx, cy);
        syncZoomRange();
    }, { passive: false });

    const zr = document.getElementById('zoomRange');
    if (zr) {
        zr.addEventListener('input', function () {
            setCropperZoom(parseFloat(this.value));
        });
    }
}

// Génère l'image carrée recadrée (data URL JPEG) telle qu'affichée dans le cercle
function getCroppedDataUrl() {
    if (!cropper.loaded || !cropper.img) return null;
    const OUT = 512;
    const canvas = document.createElement('canvas');
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUT, OUT);

    const k = OUT / cropper.stageSize;
    const ds = cropper.baseScale * cropper.scale;
    ctx.drawImage(
        cropper.img,
        cropper.x * k,
        cropper.y * k,
        cropper.natW * ds * k,
        cropper.natH * ds * k
    );
    return canvas.toDataURL('image/jpeg', 0.85);
}

function resizeImage(dataUrl, callback) {
    var img = new Image();
    img.onload = function () {
        var canvas = document.createElement('canvas');
        var ctx = canvas.getContext('2d');
        var maxWidth = 1024;
        var width = img.width;
        var height = img.height;

        // Calculer les nouvelles dimensions en gardant le ratio
        if (width > maxWidth) {
            height = height * (maxWidth / width);
            width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;

        // Dessiner l'image redimensionnée
        ctx.drawImage(img, 0, 0, width, height);

        // Convertir en base64 avec compression
        callback(canvas.toDataURL('image/jpeg', 0.7));
    };
    img.src = dataUrl;
}

function showSuccess(message) {
    $('#successMessage').text(message);
    const modal = new bootstrap.Modal(document.getElementById('successModal'));
    modal.show();
    setTimeout(() => modal.hide(), 2000);
}

function showError(message) {
    $('#errorMessage').text(message);
    const modal = new bootstrap.Modal(document.getElementById('errorModal'));
    modal.show();
    setTimeout(() => modal.hide(), 2500);
}

function showInfo(message, duration = 2000) {
    $('#infoMessage').text(message);
    const modalEl = document.getElementById('infoModal');
    const modal = new bootstrap.Modal(modalEl);
    modal.show();

    // Fermer automatiquement après 'duration' ms
    setTimeout(() => {
        const instance = bootstrap.Modal.getInstance(modalEl);
        if (instance) instance.hide();
    }, duration);
}
function hideInfo() {
    const modal = bootstrap.Modal.getInstance(document.getElementById('infoModal'));
    if (modal) modal.hide();
}

function uploadImg() {
    const imageData = getCroppedDataUrl();

    if (!imageData) {
        showError("Veuillez d'abord sélectionner une image.");
        return;
    }

    const accessToken = localStorage.getItem('access_token');
    const username = localStorage.getItem('username');

    if (!accessToken || !username) {
        showError("Vous devez être connecté pour uploader un fichier.");
        window.location.hash = "#login";
        return;
    }

    // 🕓 Afficher le modal de chargement
    showInfo("Téléversement de votre image en cours...", 2000);

    $.ajax({
        url: url + "/upload.php",
        method: "POST",
        dataType: "json",
        data: {
            image: imageData,
            access_token: accessToken,
            username: username
        },
        success: function (data) {
            hideInfo(); // masquer le modal de chargement

            if (typeof data !== "object" || data === null) {
                showError("Erreur de format de réponse du serveur.");
                return;
            }

            if (data.success) {
                // Ne mettre à jour localStorage que si le message ne contient pas "soumise pour validation"
                // (pour les professeurs, l'image sera mise à jour après approbation admin)
                const successMsg = data.success || '';
                if (!successMsg.includes('soumise pour validation')) {
                    localStorage.setItem('image', imageData);
                }
                
                const modal = new bootstrap.Modal(document.getElementById('successModal'));
                const msg = successMsg + (successMsg.includes('soumise pour validation') ? "\nUn administrateur va être notifié et pourra valider ou refuser cette photo." : "");
                $('#successMessage').text(msg);
                modal.show();

                // redirection après fermeture du modal
                document.getElementById('successModal').addEventListener('hidden.bs.modal', () => {
                    window.location.hash = "#ModifierProfil";
                }, { once: true });

            } else if (data.error) {
                let errorMsg = data.error || "Une erreur est survenue lors de l'upload.";
                if (data.details) {
                    errorMsg += "\nDétails: " + data.details;
                }
                showError(errorMsg);
            }
        },
        error: function (xhr, status, error) {
            hideInfo();
            
            // Vérifier si le token est invalide ou expiré
            if (xhr.responseText && (
                xhr.responseText.includes("Token d'accès invalide ou expiré") ||
                xhr.responseText.includes("invalide ou expiré") ||
                xhr.responseText.includes("Invalid or expired token")
            )) {
                // Nettoyer le localStorage
                localStorage.removeItem("access_token");
                localStorage.removeItem("username");
                localStorage.removeItem("first_name");
                localStorage.removeItem("image");
                
                showError("Votre session a expiré. Vous allez être redirigé vers la connexion.");
                setTimeout(function () {
                    window.location.hash = "#login";
                    if (typeof route === 'function') route();
                }, 2000);
                return;
            }
            
            // Si l'erreur est un parsererror, afficher la réponse brute pour diagnostiquer
            if (status === "parsererror" && xhr && xhr.responseText) {
                showError("Erreur de format de réponse du serveur.\n" + xhr.responseText);
            } else {
                showError("Erreur de connexion : " + error);
            }
        }
    });
}