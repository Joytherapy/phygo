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

## Prima build sul Mac nuovo, passo per passo

1. Installa **Xcode** dall'App Store (circa 10 GB) e aprilo una volta per accettare la licenza.
2. Installa **Node.js** LTS da nodejs.org e **Git** (Xcode lo chiede da solo al primo `git`).
3. Nel Terminale: `git clone https://github.com/Joytherapy/phygo.git`, poi `cd phygo/mobile`.
4. `npm install`, poi `npx cap sync ios`.
5. `npx cap open ios`: si apre Xcode con il progetto **App**.
6. In Xcode: **Settings → Accounts**, aggiungi il tuo Apple ID. Poi seleziona il target **App → Signing & Capabilities** e scegli il tuo Team.
7. Collega l'iPad con il cavo, sceglilo in alto come destinazione e premi **▶ (Run)**. Sull'iPad: **Impostazioni → Privacy e sicurezza → Modalità sviluppatore** attiva, la prima volta.
8. Per mandare l'app ai tester o in revisione serve l'iscrizione all'Apple Developer Program (99 USD l'anno): **Product → Archive**, poi **Distribute App → App Store Connect**.

Se un passo si blocca, copia il messaggio di errore e mandamelo così com'è.

## Da decidere prima del primo invio agli store

- `appId` (`app.phygo`): diventa permanente dopo il primo caricamento.
- Abbonamenti dentro l'app (Apple/Google) o solo sul sito.
- Le funzioni native minime per superare la revisione Apple (regola 4.2):
  oggi l'app carica il sito, e da sola rischia il rifiuto.
