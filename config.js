/* =====================================================================
   CONFIGURAÇÃO — preencha com as suas chaves antes de publicar o app.
   Nenhuma chave aqui é secreta o suficiente para ficar 100% protegida
   num app que roda só no navegador — veja o README.md para saber como
   restringir cada chave (por domínio) e reduzir o risco de abuso.
   ===================================================================== */

// 1) Firebase — Console do Firebase > Configurações do projeto > "Seus apps"
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBCfu_iZO7LHfVp8uyeUWxSm2wHJZ77S1Q",
  authDomain: "speakup-378c5.firebaseapp.com",
  projectId: "speakup-378c5",
  storageBucket: "speakup-378c5.firebasestorage.app",
  messagingSenderId: "885463208084",
  appId: "1:885463208084:web:1aa40a17de8f7ffb546481"
};

// 2) IAs — As configurações e chaves de API (Gemini, Groq, OpenAI)
//    foram movidas para o Perfil do Usuário e são salvas no Firestore.
