# Scoutvia – pregledač za Windows

Pravi pregledač sa **karticama**, **trakom za adresu** i dugmićima **nazad / napred / osveži / početna**. Početna stranica je **tvoja Scoutvia sa Firebase-a**, pa prvo postavi paket **Scoutvia-Server**.

## Šta ume

- **Kartice**: nova (`+` ili Ctrl+T), zatvaranje (× , srednji klik ili Ctrl+W), prevlačenje da promeniš redosled, Ctrl+Tab za sledeću.
- **Traka za adresu**: upiši adresu sajta (npr. `apr.gov.rs`) ili **reči**, pa se traže preko **Scoutvia** (kartica Internet).
- **Nazad / napred / osveži / početna**, Alt+← / Alt+→, F5, Alt+Home.
- **Narandžasto dugme Scoutvia** otvara Scoutvia u novoj kartici.
- **Dugme 📄 Izveštaj** odmah otvara pravljenje izveštaja o biznis ideji za kupca (35 jezika). **PDF** se čuva direktno u fajl (program pita gde, pa ga otvori); **Word** se preuzima kao .doc.
- Desni klik na označen tekst nudi i **„Napravi izveštaj za ovu ideju“**.
- **Desni klik**: otvori link u novoj kartici, kopiraj link, sačuvaj sliku, „Traži na Scoutvia“ za označen tekst.
- **Zum**: Ctrl + / Ctrl − / Ctrl+0. **Ceo ekran**: F11 (i za YouTube video).
- **Pamti kartice**: kad ponovo otvoriš program, vrate se kartice koje su bile otvorene.
- **Preuzimanje fajlova**: pita gde da sačuva.
- Prijava u Scoutvia ostaje zapamćena.
- Sajtovima su dozvoljeni samo ceo ekran i kopiranje; kamera, mikrofon i lokacija su odbijeni.

## Kako dobiješ instalaciju (.exe)

1. Napravi **nov GitHub repozitorijum** (npr. `scoutvia-program-windows`) i postavi u njega ceo sadržaj ovog foldera (sa skrivenim folderom `.github`).
2. **Settings → Secrets and variables → Actions → Variables → New repository variable**
   - Name: `SCOUTVIA_URL`
   - Value: `https://TVOJ-PROJEKAT.web.app`
3. **Actions → Windows program → Run workflow**.
4. Za ~5 minuta: **Code → Releases** → preuzmi `Scoutvia-Setup-1.0.X.exe` i pokreni ga.
5. Ako Windows kaže „Windows protected your PC“ (program nije digitalno potpisan): **More info → Run anyway**.

Bez GitHub-a, na Windows računaru: upiši adresu u `desktop/config.json`, pa u folderu `desktop` pokreni `npm install` i `npm run dist`; instalacija je u `desktop/dist`.

## Napomena

Neki sajtovi (npr. Google prijava) ponekad odbijaju prijavu u manje poznatim pregledačima. Tada taj sajt otvori u Chrome-u ili Edge-u.
