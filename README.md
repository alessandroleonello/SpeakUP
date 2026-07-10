# SpeakUp — treino de conversação em inglês

App web, mobile-first, para brasileiros praticarem conversação em inglês por texto ou voz,
com feedback de gramática/vocabulário sempre em português.

Arquivos:
- `index.html` — estrutura das telas
- `styles.css` — visual (tema "caderno de correção": verde-tinta + anotações em âmbar)
- `config.js` — **é aqui que você configura as credenciais do Firebase**
- `app.js` — toda a lógica (auth, chat, IA, voz, Firestore)

## 1. Firebase (login + banco de dados, plano gratuito "Spark")

1. Crie um projeto em https://console.firebase.google.com
2. **Authentication** → Sign-in method → ative **Google**.
3. **Firestore Database** → criar banco (modo produção).
4. Em Configurações do projeto → "Seus apps" → adicione um app Web → copie o objeto de
   config e cole em `config.js` (`FIREBASE_CONFIG`).
5. Em Authentication → Settings → **Authorized domains**, adicione o domínio onde for
   publicar (ex.: `seuapp.web.app`, ou `localhost` para testar).
6. Regras do Firestore (Firestore → Regras) — cada usuário só acessa os próprios dados:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
      match /conversations/{convId} {
        allow read, write: if request.auth != null && request.auth.uid == userId;
      }
    }
  }
}
```

## 2. Chaves de IA (Escolha do Usuário)

O app permite que cada usuário escolha qual provedor de IA prefere utilizar (**Google Gemini**, **Groq Cloud** ou **OpenAI ChatGPT**) e salve sua própria chave de API pessoal. Dessa forma, as cotas e limites são geridos de forma individual por usuário.

- **Gemini**: https://aistudio.google.com/app/apikey
- **Groq**: https://console.groq.com/keys
- **OpenAI (ChatGPT)**: https://platform.openai.com/api-keys

A chave é configurada pelo usuário final diretamente na tela de **Perfil** do aplicativo após fazer login com a sua conta Google.

## 3. Importante: segurança das chaves de API

Como cada usuário insere suas próprias chaves de API diretamente no app, os dados são armazenados de forma persistente e segura no **Firebase Firestore** sob o documento privado do usuário (`users/{userId}`). 

As regras de segurança do Firestore incluídas abaixo garantem que nenhum outro usuário consiga ler ou escrever as chaves de API além do próprio dono da conta Google logada.

## 4. Rodando localmente

Por causa do `fetch`/módulos, abra com um servidor simples (não funciona bem com
`file://`):

```bash
npx serve .
# ou
python3 -m http.server 8080
```

Depois acesse `http://localhost:8080`.

## 5. Publicando de graça

Qualquer hospedagem estática grátis serve: **Firebase Hosting** (mesmo projeto,
`firebase deploy`), Netlify, Vercel ou GitHub Pages.

## 6. Limitações conhecidas

- **Reconhecimento de voz (fala do aluno)**: usa a Web Speech API do navegador —
  funciona bem no Chrome/Edge (Android e desktop). No Safari/iOS o suporte é parcial
  ou ausente; nesse caso o app avisa o usuário e sugere o modo texto.
- **Voz da IA (texto → fala)**: usa `speechSynthesis`, suportado na maioria dos
  navegadores modernos.
- O app guarda as chaves de API com segurança no Firestore do usuário de forma persistente, carregando-as automaticamente ao fazer login com o Google para que ele não precise digitá-las a cada acesso.

## 7. Ideias de próximos passos

- Botão de "ouvir novamente" a resposta da IA.
- Nível de inglês ajustado automaticamente com base no histórico de erros.
- Migrar as chamadas de IA para uma Cloud Function (mais seguro).
- Adicionar mais temas (ex.: "Pedindo Delivery", "Ligação Telefônica").
