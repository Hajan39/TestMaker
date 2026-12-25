# Ochrana PDF, QR a evidence přístupů

Jak funguje ochrana vytištěných testů, co je potřeba k jejímu provozu a jak ji
ověřit na papíře. Ochrana focení ani použití AI nezabrání — zviditelňuje původ
papíru a eviduje otevření QR kódu.

## Jak to funguje

1. Škola zapne přepínač „Chránit vytištěné testy" ve Správě (`schools.pdf_protection`).
   Přepínač platí **jen pro nově stahovaná PDF**.
2. Každé stažení PDF (zadání, vyplněná verze, odkaz na tisk) si rezervuje číslo
   vydání `TM-XXXX-XXXX` (`pdf_editions`, stav `pending`), vykreslí PDF a teprve
   pak vydání označí jako `issued`. Když vykreslení selže, rezervace se smaže;
   když funkce spadne uprostřed, zůstane `pending` — nikde se neukazuje, QR nic
   neeviduje a údržba ji do hodiny odstraní.
3. PDF nese vodoznak, ochranný vzor, mikrotext, číslo vydání a QR na
   `/vydani/<číslo>`. Rozložení testu se nemění.
4. Stránka `/vydani/<číslo>` je veřejná a neprozradí školu, test ani otázky.
   Otevření eviduje podle vydání, ne podle aktuálního nastavení školy — papíry
   vytištěné před vypnutím ochrany evidují dál.
5. Učitel vidí historii v nabídce Stáhnout → „Vydání a přístupy". Podle čísla
   přečteného z papíru tam dohledá vydání napříč testy, které smí vidět.

Unikátní kopie (volitelné): jeden soubor s až 35 kopiemi, každá má vlastní
vydání a QR. Aplikace neukládá, který žák dostal kterou kopii.

### Co číslo vydání říká a co ne

- **Jedno vydání = jedno stažení**, ne jeden papír. Když se tentýž soubor
  vytiskne třicetkrát nebo se papír zkopíruje, mají všechny kusy stejné číslo.
  Jednotlivé papíry rozliší jen unikátní kopie, a ani ty po okopírování.
- Číslo je náhodné. Nedá se z něj odvodit škola, test, varianta ani odpovědi;
  vazbu zná jen databáze a ukáže ji jen tomu, kdo test smí vidět.
- Ke každému vydání je uložený test, varianta a čas, **ne obsah**. Když se test
  po vytištění přeskládá, číslo pořád vede k témuž testu a variantě, ale
  aplikace už neukáže tehdejší pořadí otázek. Rozhoduje papír.
- Z fotky, na které není čitelné číslo ani QR (výřez, rozmazání, přepis), se
  vydání určit nedá a aplikace ho neodhaduje.

Co z toho plyne pro obranu proti řešení testu přes AI, je
v `docs/opisovani-a-ai.md`.

Bez ochrany zůstávají: Word (nabídka na to upozorňuje), hlavolamy a náhledy
šablon.

## Co se eviduje

| Událost | Kdy vznikne |
| --- | --- |
| otevření / opakované otevření | stránka se potvrdí skriptem z viditelné záložky; bez JavaScriptu obrázkem v `<noscript>` |
| automatický požadavek | stránku načte rozpoznaný robot, náhled odkazu nebo AI nástroj |

- IP adresa se vůbec nečte. Z User-Agent se odvodí jen hrubý štítek (telefon,
  počítač, náhled odkazu…), sám se neukládá ani nehashuje. Rozdělení podle něj
  je orientační.
- Návštěvníci se nerozlišují: žádný otisk zařízení, cookies ani úložiště
  prohlížeče. Každé načtení stránky je jedno otevření, i když ji obnoví tentýž
  člověk. Číslo načtení v podepsaném tokenu je náhodné a slouží jen k tomu, aby
  se totéž potvrzení odeslané dvakrát nezapsalo dvakrát.
- Limity jsou na vydání a na celou aplikaci, nikdy na návštěvníka: 120 událostí
  na vydání za 10 minut, 1000 na vydání celkem (obojí zvlášť pro otevření
  a pro roboty) a 3000 za 10 minut pro všechna vydání dohromady. Počítají se
  v databázi, platí napříč instancemi.
- Stažení přes odkaz na tisk: 150 za 5 minut na jeden test, počítáno v databázi
  pro všechny instance dohromady. Adresa odesílatele se u tisku nepoužívá vůbec.
- Záznam není důkazem porušení pravidel ani identifikací žáka.

## Provoz

**Proměnné prostředí**

- `AUTH_SECRET` — povinné v produkci. Podepisuje se jím potvrzení otevření.
  Bez něj má každá instance vlastní náhodný klíč a
  potvrzení vydané jednou instancí druhá odmítne (stránka pak poctivě řekne,
  že se přístup nepodařilo zaznamenat).
- `APP_URL` — doporučené mimo Vercel, jinak se adresa v QR odvozuje z hlaviček.

**Mazání po 180 dnech**

- Denně běží workflow `.github/workflows/udrzba-databaze.yml`
  (`pnpm --filter @testmaker/web db:udrzba`): smaže události starší než
  180 dní, smaže otisky, které evidence ukládala dřív, a odstraní nedokončená vydání. Používá
  stejná tajemství `TURSO_DATABASE_URL` a `TURSO_AUTH_TOKEN` jako migrace.
- GitHub plánované běhy vypne po 60 dnech bez aktivity v repozitáři; pak je
  nutné workflow v Actions znovu povolit.
- Pojistky: aplikace maže příležitostně sama při zápisu (zhruba jednou za
  200 zápisů) a přehled pro učitele události starší než 180 dní nikdy neukáže.
- Na vlastním hostingu bez GitHub Actions spouštějte `db:udrzba` z cronu.

## Ověření na rasterizovaném PDF

```bash
cd packages/core
RENDER_SAMPLES=1 pnpm exec vitest run test/protection-images.test.ts
```

Test vykreslí chráněné a nechráněné PDF, převede je na obrázky a simuluje
fotografie: celou stránku, výřez otázky, otázku s odpověďmi, detail textu,
natočení, perspektivu, horší světlo s kompresí a nízké rozlišení. Měří
viditelnost ochranného vzoru, kontrast textu a čitelnost modulů QR ve všech
vestavěných šablonách. Obrázky uloží do `packages/core/test/tmp/ochrana/`.

Nezávislé dekódování QR a OCR nad uloženými obrázky (není součástí testů):

```bash
pip install opencv-python-headless
python3 -c "import cv2,glob; d=cv2.QRCodeDetector(); [print(f, d.detectAndDecode(cv2.imread(f))[0] or 'nepřečteno') for f in sorted(glob.glob('test/tmp/ochrana/*.png'))]"
tesseract test/tmp/ochrana/cela-stranka-s-ochranou.png - -l ces
```

OpenCV je slabší než čtečka v telefonu — malý kód na celé stránce najde až po
zvětšení nebo výřezu horního okraje.

## Fyzické ověření tisku (ručně)

Simulace tisk nenahradí. Před nasazením ve škole a po každé změně ochranné
vrstvy:

1. Stáhněte chráněné zadání ve všech používaných šablonách (klasická,
   kompaktní, pracovní listy) a jeden soubor unikátních kopií.
2. Vytiskněte na školní tiskárně dvakrát: ve skutečné velikosti (100 %)
   a s volbou „Přizpůsobit stránce". Černobíle i barevně, pokud se obojí používá.
3. Zkontrolujte na papíře:
   - QR v pravém horním rohu je celý. Kód leží asi 2 mm od horního okraje
     papíru; tiskárna s nepotiskovatelným okrajem ho při 100 % může oříznout.
   - Číslo vydání v patičce (nebo vedle QR u šablon bez patičky) je čitelné.
   - Text otázek je čitelný stejně jako bez ochrany.
4. Načtěte QR telefonem s iOS (Fotoaparát) a s Androidem (Chrome nebo Google
   Lens) ze vzdálenosti, ze které se fotí celý papír, i zblízka. Kompaktní
   šablona má kód jen 8,5 mm (modul 0,26 mm) — ověřte ji zvlášť.
5. Na telefonu má být vidět „Tento přístup byl zaznamenán." a čas; v přehledu
   „Vydání a přístupy" přibude otevření u správného vydání (u unikátních kopií
   u správné kopie).
6. Papír zkopírujte na kopírce a kroky 3–5 zopakujte s kopií.
7. Vyfoťte jednu otázku zblízka: ve vodoznaku má být okem čitelné číslo vydání.

Když QR při 100 % tiskárna ořízne nebo ho telefon nenačte, tiskněte s volbou
„Přizpůsobit stránce", nebo použijte šablonu s větším horním okrajem.
