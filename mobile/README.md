# PHYGO per iOS e Android

Guscio nativo [Capacitor](https://capacitorjs.com) attorno all'app web PHYGO.
L'app apre il sito su Vercel (`server.url` in `capacitor.config.ts`), quindi
ogni rilascio web arriva anche alle app senza aggiornare gli store. Le funzioni
che il web non ha (doppio tap della Pencil, "Apri in PHYGO" dalla Share Sheet,
notifiche) si aggiungono come plugin nativi.

Questa cartella è separata dall'app Next.js: ha il suo `package.json` e non
entra nella build di Vercel.

## Cosa serve

| Piattaforma | Per compilare | Account |
| --- | --- | --- |
| iOS / iPadOS | Un Mac con Xcode 16+, oppure un servizio cloud con macOS (Codemagic, GitHub Actions `macos-latest`) | Apple Developer Program, 99 USD l'anno |
| Android | Android Studio (Windows, Mac o Linux) | Google Play Console, 25 USD una volta |

## Comandi

```bash
cd mobile
npm install
npx cap sync          # copia config e www/ nei progetti nativi
npx cap open ios      # apre Xcode (solo Mac)
npx cap open android  # apre Android Studio
```

Per provare l'app contro un'anteprima Vercel invece che contro il sito
principale: `PHYGO_APP_URL=https://<anteprima>.vercel.app npx cap sync`.

## Da decidere prima del primo invio agli store

- `appId` (`app.phygo`): diventa permanente dopo il primo caricamento.
- Abbonamenti dentro l'app (Apple/Google) o solo sul sito.
- Le funzioni native minime per superare la revisione Apple (regola 4.2):
  oggi l'app carica il sito, e da sola rischia il rifiuto.
