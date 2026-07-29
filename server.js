require('dotenv').config();
const express = require('express');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const cloudinary = require('cloudinary').v2;
const multer = require('multer');
const path = require('path');

// 1. Inicializar Firebase Admin SDK dinámicamente
// Si existe la variable FIREBASE_SERVICE_ACCOUNT (en Render), la convierte de texto a JSON.
// Si no existe (en tu PC), carga el archivo local firebase-key.json.
let serviceAccount;

if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  try {
    serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  } catch (err) {
    console.error('Error al parsear FIREBASE_SERVICE_ACCOUNT desde .env:', err.message);
  }
} else {
  serviceAccount = require('./firebase-key.json');
}

initializeApp({
  credential: cert(serviceAccount)
});

const db = getFirestore();

// 2. Configurar Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// 3. Configurar Multer (procesa archivos subidos en memoria)
const upload = multer({ storage: multer.memoryStorage() });

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Función para limpiar nombres y evitar caracteres extraños en los archivos de Cloudinary
const limpiarNombre = (texto) => {
  return (texto || 'postulante')
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "_");
};

// RUTA POST: Registrar postulante y subir demo
app.post('/api/postular', upload.single('demo'), async (req, res) => {
  try {
    const { nombre, email, telefono, categoria, ciudad, redes } = req.body;
    const file = req.file;

    if (!file) {
      return res.status(400).json({ success: false, message: 'Por favor selecciona un archivo de demo.' });
    }

    // Identificador para Cloudinary: "juan_perez_1722273664"
    const nombreLimpio = limpiarNombre(nombre);
    const customPublicId = `${nombreLimpio}_${Date.now()}`;

    const uploadResult = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          resource_type: 'auto',
          folder: `casting_qandina/${categoria || 'general'}`,
          public_id: customPublicId,
          context: { postulante: nombre, email: email } 
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );
      stream.end(file.buffer);
    });

    const nuevoPostulante = {
      nombre: nombre || '',
      email: email || '',
      telefono: telefono || '',
      categoria: categoria || 'General',
      ciudad: ciudad || '',
      redes: redes || '',
      demoUrl: uploadResult.secure_url || '',
      cloudinaryId: uploadResult.public_id || '',
      estado: 'Pendiente de revisión',
      fechaRegistro: FieldValue.serverTimestamp() 
    };

    const docRef = await db.collection('postulantes').add(nuevoPostulante);

    res.json({
      success: true,
      message: '¡Postulación enviada correctamente!',
      id: docRef.id,
      demoUrl: uploadResult.secure_url
    });

  } catch (error) {
    console.error('Error en /api/postular:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// RUTA GET: Ver todas las postulaciones (para el jurado)
app.get('/api/postulantes', async (req, res) => {
  try {
    const snapshot = await db.collection('postulantes').orderBy('fechaRegistro', 'desc').get();
    const postulantes = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    res.json({ success: true, postulantes });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor iniciado en el puerto ${PORT}`);
});