# Změny

Formát vychází z [Keep a Changelog](https://keepachangelog.com/cs/1.1.0/).

## [Nevydáno]

### Přidáno

- **Barvy a logo školy.** Správce je zadá ve Správě → Vzhled a hned vidí, jak
  bude papír vypadat. Přibyly dvě šablony „Barvy školy", pro písemky a pro
  pracovní listy, v PDF i ve Wordu. Logo se ukáže i v horní liště. Moc světlá
  barva se pro tisk sama ztmaví. Výchozí šablony zůstávají stejné a dokud škola
  barvy nemá, nové šablony se nenabízejí.
- **Základ pro prezentace** (jen v `packages/core`, v aplikaci zatím není):
  upravitelný PowerPoint z obsahu a vzhledu školy.
- **Test z přiloženého podkladu.** K zadání na Přehledu jde přidat až tři
  soubory (PDF, DOCX, PPTX, ODT, ODP, TXT…). Asistent navrhne, do kterého tématu
  patří, po potvrzení je uloží jako materiál a otázky udělá jen z nich, vždy
  s citací. Když text nestačí, řekne to. Zmíněná kapitola má přednost.
- **PowerPoint (PPTX).** Čte se text snímků, tabulky i poznámky, a to při
  každém nahrávání materiálů.
- **Srozumitelné důvody u nečitelných souborů.** Poškozený soubor, heslo, obsah
  neodpovídající příponě i příliš velký obsah mají vlastní hlášku s radou.
- **Upravit pomocí AI.** V editoru písemky jde napsat, co se má změnit
  („zjednoduš pro 4. třídu", „otázka 3 je moc lehká", „zkrať na 5 otázek").
  Vznikne návrh: u každé změny je vedle sebe stará a nová otázka a zaškrtne se,
  co použít. Test se změní až potvrzením a uloží až tlačítkem Uložit.
- **Podobný test.** Asistent umí vyjít z dřívějšího vlastního testu: stačí ho
  v zadání zmínit nebo u něj na Přehledu zvolit „Podobný test". Převezme počet
  a typy otázek, obtížnost, varianty, šablonu a hlavičku; co zadání říká jinak,
  má přednost. Otázky z původního testu ani jejich lehčí a těžší verze se
  nepoužijí. Testy kolegyň se nenabízejí, ani sdílené.
- **Přehled a asistent.** Úvodní stránka je nově Přehled: do pole se napíše,
  jaký test je potřeba, a asistent ho připraví a otevře v editoru. Bere hotové
  otázky z banky a dopíše jen ty chybějící; test je soukromý, dokud ho autorka
  nenasdílí. K tématu bez materiálů nejdřív nabídne připravit otázky: AI napíše
  výklad, uloží ho do tématu jako materiál a otázky z něj mají v testu štítek
  „ověř". Pod tím jsou počty vlastní práce a poslední testy. Ročníky se
  přesunuly na `/rocniky`, staré odkazy fungují dál.
- **Otázky hned po nahrání.** Při nahrávání materiálu do tématu i při
  hromadném importu jde zaškrtnout „Rovnou vygenerovat otázky". Použije se
  běžné nastavení (10 otázek, různá obtížnost); ve výchozím stavu je to vypnuté.
- **Vzorce v zadání.** Zlomky a odmocniny se tisknou pod sebou a s pruhem
  (zápis `{1}/{2}`, `√{16}`), ve Wordu jako upravitelné rovnice. V editoru
  otázky je lišta „Vzorce a znaky" se znaménky, indexy, řeckými a cizími
  písmeny.
- **Výpočty a slovní úlohy.** Nový typ otázky s místem na výpočet a odpověď,
  volitelně rozepsaný na zápis, výpočet a odpověď. Podkladem můžou být
  čtverečky, u kreslení i notová osnova.
- **Měnící se čísla.** Místo čísla jde do příkladu vložit `[a]` s rozsahem.
  Varianta A, varianta B i opravná písemka pak mají jiná čísla a výsledek do
  klíče spočítá aplikace.
- **Generování podle předmětu.** V cizích jazycích vznikají otázky v daném
  jazyce s českými pokyny, v matematice, fyzice a chemii i nové příklady podle
  postupu z materiálu. Předmět se pozná podle názvu.
- **Obrázky v otázkách.** Ke každé otázce jde přidat mapa, schéma nebo fotka:
  ze souboru, ze schránky, ze stránky PDF nebo z dokumentu Word a PowerPoint,
  i jen výřez. Nový typ „Popis obrázku": kliknutím se do obrázku vloží čísla
  a žáci je popíšou. Tiskne se v PDF i ve Wordu. Obrázky, které měsíc nikdo
  nepoužívá, smaže denní údržba.
- **Vzorce a cizí písma v PDF.** Indexy a mocniny (H₂O, 10⁻³), řecká písmena,
  matematické značky (√ ≤ ≈ → ∠), azbuka a výslovnost se tisknou tak, jak jsou
  napsané. Dřív z nich byl otazník nebo náhradní zápis.
- **Odchod z rozepsané písemky** se potvrzuje dialogem aplikace místo okna
  prohlížeče. Nadpisy částí mají všude stejnou podobu a dlaždice tématu je pro
  klávesnici a čtečku jediný odkaz.
- **Výstupy RVP.** Na stránce ročníku jde vložit výstupy z vlastního ŠVP,
  přiřadit k nim témata a vidět, ke kterým ještě není žádná otázka. Otázky se
  počítají přes téma, jednotlivě se neštítkují. Aplikace žádné texty RVP
  nedodává. **Migrace 0014** přidává dvě tabulky, stávající data nemění.
- **Výsledky třídy a úspěšnost otázek.** U uložené písemky jde zapsat, kolik
  žáků v které úloze chybovalo (bez jmen). Stránka ukáže úlohy od nejhorších
  a jedním klikem udělá procvičení toho, co se nepovedlo. V tématu i v bance je
  u otázky vidět úspěšnost, jakmile ji psalo aspoň deset žáků, a nové
  generování se k nezvládnuté látce vrací. Výsledky vidí jen ta, kdo je
  zapsala. **Migrace 0013** přidává dvě tabulky, stávající data nemění.
- **Opravná písemka a procvičování jedním klikem.** Nabídka „Vytvořit z testu"
  v editoru vymění otázky za jiné schválené ze stejného tématu, s podobnou
  obtížností a stejnými body. Když v bance náhrada chybí, řekne to.
- **Sestavit podle zadání.** Náhodné sestavení umí i čas na vypracování (hrubý
  odhad), řazení od lehčích po těžší a výměnu jednotlivé otázky.
- **Upravené zadání pro žáka.** V nabídce Stáhnout: větší písmo, víc místa
  a vynechané úlohy. Čísla úloh zůstávají, takže platí společný klíč. Nic
  o žákovi se neukládá.
- **Nová navigace: Třídy místo Knihovny.** Úvod aplikace ukazuje dlaždice tříd
  (ročníky v předmětech) seskupené podle předmětu. Poslední otevřená třída se
  pamatuje a otevře automaticky. Lišta zůstává jednoduchou: Třídy · Testy ·
  Hlavolamy · Šablony (+ Správa pro správce).
- **Třída má vlastní stránku** se seznamem témat, počtem materiálů a otázek,
  a ukazatelem běžícího generování. Přidat, přejmenovat, přesunout a smazat
  téma / předmět / ročník jde přímo tady.
- **Obnovení smazaných otázek v tématu.** Filtr „Smazané (N)" nabídne vrácení
  smazaných otázek zpět do seznamu bez dalšího importu či generování.
- **Přegenerování s důvodem.** Na kartě otázky se nabídne nepovinný důvod jako
  štítek (Nedává smysl, Špatné možnosti, Odpověď v materiálu není, Moc těžká,
  Moc lehká, Špatná čeština) a volitelná poznámka navíc; jen „Moc těžká" a
  „Moc lehká" posunují obtížnost náhrady o stupeň, ostatní důvody ji nechávají
  beze změny.
- **Otázky z Claude Code.** Na stránce tématu jde **stáhnout materiály** jako
  jeden textový soubor (s ročníkem a otázkami, které už v tématu jsou),
  v Claude Code z nich příkazem `/otazky` nechat napsat otázky a soubor
  **nahrát zpátky** do tématu. Nahrání kontroluje totéž co generování
  v aplikaci a co neprojde, vypíše s důvodem.
- **Zkušební generování** (`generate:try`) ze staženého souboru bez databáze —
  výsledek se zapíše do Markdownu k ručnímu hodnocení a srovnání modelů.
- **Kontrola citace.** Každá vygenerovaná otázka musí doslova citovat větu
  z materiálu; otázka s citací, která v materiálu není, se zahodí.
- **Lehčí a těžší verze otázky.** Z nabídky Přegenerovat jde místo nahrazení
  vytvořit novou otázku ze stejné pasáže s obtížností o stupeň jinou; původní
  otázka zůstává a karta ukáže odkaz na obě verze. Tlačítko je vypnuté na
  krajní obtížnosti (1 nebo 3). Lehčí verze těžší verze se váže na původní
  (kořenovou) otázku, ne na řetěz mezi sebou — karta tak vždycky ukazuje
  všechny verze pohromadě. **Vyžaduje migraci 0019** (`questions.variant_of`) —
  před nasazením spusť nad `local.db` zálohovaně:
  `cd apps/web && cp local.db local.db.pred-migraci && pnpm db:migrate`.
  Stejnou migraci musí dostat i produkční databáze v Tursu dřív, než se
  nasadí kód (ručně `pnpm db:migrate` proti Tursu; workflow `migrate.yml`
  běží až po pushi do `main`, souběžně s nasazením) — jinak nasazená
  aplikace spadne na chybějícím sloupci.
- **Lehčí a těžší verze celé písemky.** V editoru testu vznikne soukromá
  kopie („‹název› – lehčí" / „‹název› – těžší"), ve které se každá položka
  nahradí existující verzí o stupeň jinou, nebo se vygeneruje nová. Položky
  bez otázky v bance, hlavolamy, otázky na kraji obtížnosti a otázky, u
  kterých se generování nepovedlo, zůstanou beze změny; výsledek řekne,
  kolik jich zůstalo původních. Neuložené změny v editoru si aplikace nechá
  nejdřív uložit.
- **AI teď generuje osm typů otázek** místo tří — přibyly přiřazování dvojic,
  řazení, doplňování do textu, výběr více možností i volná odpověď. Tabulku
  a popis obrázku model dál nezvládá; zůstávají na ruční psaní nebo na
  `/otazky`.

- **Předmět, ročník i téma jde založit a přejmenovat ručně**, bez importu
  materiálů. Do prázdného tématu si tak jde rovnou psát vlastní otázky a název
  převzatý z názvu složky se dá opravit.
- **Název písemky je vidět v hlavičce** skladače, ne schovaný v postranním
  panelu; když chybí, aplikace na pole rovnou skočí.
- **Hromadné schválení a zamítnutí jde vzít zpět.** Aplikace řekne, co udělala,
  a deset sekund nabízí návrat do původního stavu.
- **Náhodně sestavená písemka.** Učitelka zaškrtne okruhy (klidně celý ročník),
  řekne kolik otázek nebo kolik bodů, jaké typy a obtížnost, a aplikace test
  poskládá — otázky rozprostře mezi vybraná témata i mezi typy. Los jde
  zopakovat („Zamíchat znovu“), nic se neukládá bez potvrzení a vložené
  položky jdou v osnově dál upravit.
- **Stavy načítání.** Místo zmrzlé plochy se ukáže kostra obsahu ve tvaru
  toho, co přijde, a tlačítka akcí po dobu běhu říkají, co dělají
  („Schvaluji…“, „Mažu…“). Kostra se objevuje se zpožděním, aby u rychlé
  odpovědi nezablikala.
- **Dogenerování na cílový počet.** U tématu i u hromadného generování jde
  místo „vytvoř N nových“ zvolit „doplň téma na N otázek celkem“; zamítnuté
  se do počtu nepočítají, takže po kontrole konceptů stačí dorovnat počet.
  Detail tématu ukazuje, kolik otázek v něm už je a kolik jich přibude.
- **Hromadné generování z příkazové řádky** (`generate:bulk`) pro celý
  ročník, předmět, nebo celou knihovnu — nepotřebuje otevřené okno.

- **Hotová písemka se nemění pod rukama.** Při zařazení otázky do testu se
  uloží snímek jejího obsahu; pozdější úprava ani smazání otázky v bance už
  vytištěný test nezmění. V osnově je vidět, že se banka mezitím rozešla.
- **Nadpis, pokyn a zalomení strany jde vložit kamkoli** do osnovy, ne jen na
  konec, a táž otázka smí být v testu víckrát (rozcvička a pak znovu v jiné
  části).
- **Počet řádků na odpověď se nastavuje v testu.** U volné odpovědi si učitelka
  zvolí, kolik místa žák dostane, aniž by měnila otázku v bance — v opakování
  na závěr roku se hodí víc místa než v desetiminutovce.
- **Testy webové vrstvy.** Ukládání testů, mazání v knihovně, rozpoznávání
  duplicit i chování bez klíče k modelu mají vlastní testy nad dočasnou
  databází; dřív nebyl otestovaný ani jeden API endpoint.
- **CI/CD přes GitHub Actions.** Každý push a pull request projde
  typecheckem, testy a buildem (`ci.yml`); po mergi do `main` se navíc
  spustí migrace produkční Turso databáze (`migrate.yml`), a to i ručně
  přes „Run workflow“. Bez nastavených tajemství `TURSO_DATABASE_URL` a
  `TURSO_AUTH_TOKEN` se migrace sama přeskočí a napíše to do logu, místo
  aby spadla.
- **Tmavý režim.** Přepínač v liště nabízí světlý, tmavý a „podle systému“;
  volba se pamatuje v prohlížeči a nastaví se ještě před vykreslením, takže
  nic neproblikne. Barvy jsou jen tokeny, komponenty o režimu nevědí.
- **Hromadný výběr všude, kde se zaškrtává.** V otázkách tématu „Vybrat vše“
  vezme vše, co projde filtrem, v bance otázek jde zaškrtnout celé téma i celý
  filtr naráz a u typů otázek se všechny vrátí jedním tlačítkem.
- **Dlaždice tématu na dvou řádcích:** název nahoře, pod ním počet materiálů
  a kolik otázek čeká na kontrolu. Z přehledu ročníku je tak vidět, kde je
  práce, bez otvírání tématu.
- **Fronta ke kontrole vygenerovaných konceptů.** Otázky se procházejí jedna po
  druhé místo dlouhého seznamu, u každé je vidět úryvek materiálu, ze kterého
  vznikla, a schválit, zamítnout, upravit nebo přeskočit jde jen klávesnicí —
  psaní vlastního textu do políčka se přitom se zkratkami nekříží.
- **Doklad původu u vygenerované otázky.** Ke každé otázce z modelu se ukládá
  název materiálu a citovaná pasáž, ze které vznikla, takže učitelka může
  ověřit, odkud se odpověď vzala, než ji schválí.

- **Import materiálů z celé složky.** Text z PDF, ODP, ODT, ODS, DOCX, HTML a
  prostého textu se extrahuje v prohlížeči ve web workeru; na server jde jen
  text. Stejný import je k dispozici i jako skript nad složkou na disku.
- **Odvození struktury ze složek** na Předmět → Ročník → Téma, včetně názvů
  v rozloženém tvaru (macOS) a názvů poškozených při rozbalení archivu.
- **Skupiny materiálů.** Soubory popisující tutéž lekci se spojí do jedné
  skupiny a otázky se generují ze všech naráz. Obecný název bez rozlišujícího
  slova skupinu nezakládá, takže se nespojí různé lekce. Skupinu lze
  přejmenovat, sloučit s jinou a přesouvat mezi nimi jednotlivé soubory.
- **Rozpoznání téhož obsahu ve dvou formátech** (PDF vytištěné z prezentace).
  Slabší kopie se označí a do generování nevstupuje.
- **Google Gemini jako druhý poskytovatel generování.** Rozhodne přítomný klíč:
  když je vyplněný jen klíč ke Gemini, použije se on. Výchozí model je
  `gemini-flash-latest`, protože modely řady „pro“ mají na bezplatném tarifu
  nulový limit.
- **Generování otázek** přes Vercel AI SDK s vyměnitelným poskytovatelem
  (Claude, Gemini, Ollama). Průběh se streamuje, už existující zadání dostane model
  jako seznam, kterému se má vyhnout.
- **Hromadné generování** pro celý předmět nebo ročník přes frontu v databázi,
  zpracovávanou po jedné skupině.
- **Deset typů otázek** včetně doplňování do textu, přiřazování dvojic, řazení
  a doplňovací tabulky. Otázky lze upravovat i psát vlastní; k otázce jde
  připojit tabulku nebo obrázek.
- **Banka otázek** s filtry, hledáním, hromadným schvalováním a mazáním.
- **Skládání testu napříč předměty a ročníky** s nadpisy částí, pokyny,
  zalomením stránky a přepisem bodů u jednotlivých otázek.
- **Tisk do PDF na A4** s hlavičkou, body, klíčem správných odpovědí a
  variantami A/B. Test může být i bez známek.
- **Tři vestavěné šablony** (Klasická, Kompaktní, Pracovní list) uložené jako
  nastavení, ne jako kód. Náhled šablony je skutečná stránka PDF.

### Odebráno

- **Stránka Kontrola (Review).** Otázky se schvalují jen implicitně — vygenerovaná
  otázka je hned použitelná; upraví se nebo se smaže, až když je potřeba.
- **Banka otázek jako samostatná stránka.** Otázky se spravují přímo v tématu,
  kde se generují. Filtr „Smazané" umožňuje obnovit smazané otázky bez dalšího
  importu.
- **Staré adresy `/questions` a `/review` se přesměrují na `/` (úvod).**
- **Hledání v textu otázek napříč celou knihovnou.** Hledání na úvodu najde
  jen předmět, ročník nebo téma podle názvu; smazanou otázku jde najít a
  obnovit jen uvnitř jejího tématu (filtr „Smazané").

### Opraveno

- **Rozepsaná otázka nezmizí**, když se tablet otočí nebo se na úzké obrazovce
  přepne na jinou záložku a zpět.
- **Evidence přístupů při náporu.** Strop záznamů na vydání platí přesně i při
  otevření ve stejnou chvíli, první otevření je vždycky jen jedno a plné vydání
  neubírá z limitu ostatním.
- **Text napsaný hned po otevření stránky platí.** Na pomalém připojení šlo do
  pole psát dřív, než stránka naběhla; text v něm zůstal, ale hledání se
  nespustilo a úprava nadpisu nebo textu přímo na papíře by se neuložila.
- **Evidence přístupů přes QR bez IP adres a otisků.** Stránka vydání už nečte
  adresu žáka a nepočítá otisk z adresy a prohlížeče; limity platí na vydání
  a na celou aplikaci. Obnovení stránky se proto počítá jako další otevření
  a texty to říkají. Dřívější otisky smaže denní údržba.
- **Bezpečnostní aktualizace** nepřímých závislostí `parse5` a `minimatch`.
- **Odkaz na tisk bez IP adres.** Limit stahování se počítá na test, v databázi
  pro celé nasazení (150 za 5 minut), a adresa žáka se k němu nepoužívá.
  Odkaz přestane platit, když je účet autorky zablokovaný.
- **Nový test se nezaloží dvakrát** ani při dvojkliku nebo opakování po výpadku.
- **Sloučení témat** nic neztratí: duplicity a otázky se převěsí na stejný
  materiál v cílovém tématu, pracovní listy a hlavolamy zůstanou u tématu.
  Dokud nad některým z témat běží generování, sloučit nejde.
- **Limit AI na účet:** 200 požadavků za hodinu, aby zaseknutá stránka
  nevyčerpala limit celé škole.
- **Drobnější:** stejné téma se nezařadí do fronty dvakrát, nová verze souboru
  nahradí starou až ve chvíli, kdy se uloží, chybná hesla poslaná naráz se
  počítají všechna a přihlášení neprozradí, který e-mail je registrovaný.
- **Závěrečná kontrola izolace škol.** Do testu jde uložit jen otázka z banky
  vlastní školy; přihlášená učitelka zpracovává jen frontu generování své
  školy; úprava nebo smazání záznamu, který není, vrací 404 a hromadné akce
  hlásí skutečný počet změněných otázek.
- **Přesouvání z klávesnice česky.** Čtečka obrazovky při změně pořadí položek
  testu a témat hlásí pozici v seznamu česky místo anglického textu
  s interními čísly.
- **Ukázka otázek pro model** je popsaná jako otázky školy v předmětu, ne jako
  styl jedné učitelky, a bere napřed otázky ze stejného ročníku.
- **Tisk už nikdy nepřiloží klíč k zadání pro žáky.** Dřív byl klíč ve výchozím
  stavu zapnutý, takže učitelka mohla rozdat i správné odpovědi; totéž tlačítko
  v seznamu testů klíč naopak nepřidalo nikdy. Nově je všude dvojice „Zadání pro
  žáky“ a „Klíč pro mě“, pro tisk i pro stažení.
- **Fronta ke kontrole ukazuje jen koncepty.** Dědila zapnutý filtr, takže
  učitelka procházela i otázky, které už schválila.
- **Tlačítko „Smazat“ bylo červené písmo na červeném pozadí** všude, kde stálo
  v destruktivní variantě.

- **Chyby od modelu jsou česky a říkají, co dělat.** Místo „You exceeded your
  current quota" stojí u generování věta o vyčerpaném denním limitu
  bezplatného tarifu a o tom, že jde přepnout model.

- **Klíč odkazoval na značky, které na papíře nebyly.** Tvrzení u pravda/nepravda,
  mezery u doplňování i buňky doplňovací tabulky jsou teď očíslované i v zadání,
  takže se při opravování nemusí počítat řádky.
- **Řazení se po smazání otázky z banky rozešlo s klíčem.** Pořadí se míchá
  z obsahu otázky, ne z jejího identifikátoru, takže zmrazený test tiskne
  totéž zadání i klíč.
- **Náhled stránky byl v tmavém režimu nečitelný** (bílý papír s bílým písmem).
  Papír má vlastní tokeny a zůstává světlý i v tmavém rozhraní.
- **Dvě generování nad jedním tématem naráz** o sobě nevěděla a vyráběla
  duplicity. Druhé teď dostane srozumitelné odmítnutí.
- **Stejný soubor smí být ve dvou tématech.** Unikátnost obsahu platí v rámci
  tématu, ne napříč knihovnou — pracovní list používaný v 7. i 8. ročníku
  zůstane v obou.
- **Přesun a sloučení témat** přepočítají stav tématu a neponechají odkaz na
  duplicitu mimo téma, kvůli kterému se materiál navždy vynechával z generování.
- **Ovládání klávesnicí a telefon.** Prvky ukazují, kde je zaměření, a horní
  lišta se na úzké obrazovce zalomí, takže jsou všechny části dosažitelné.

### Změněno

- **Nastavení modelů jedinou proměnnou `AI_MODELS`** (žebříček
  `poskytovatel:model`, viz `apps/web/.env.example`). **Nezpětně
  kompatibilní:** proměnné `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_AUTH_TOKEN`
  a `OLLAMA_*` se už nečtou — kdo je má v `.env.local`, musí model přepsat do
  `AI_MODELS`. Správa staré proměnné pojmenuje.
- **Odebrána Ollama, Groq, Mistral, DeepInfra, Together i vlastní adresa
  (`custom`).** Zůstali tři poskytovatelé: Google Gemini, OpenRouter
  a Anthropic (jen s API klíčem).
- **Model generuje osm typů otázek** — výběr jedné i více možností,
  pravda/nepravda, krátkou i volnou odpověď, přiřazování dvojic, řazení
  a doplňování do textu. Zpočátku uměl jen tři, ostatní přibyly postupně.
  Doplňovací tabulku a popis obrázku psal nespolehlivě; zůstávají na ruční
  psaní nebo na `/otazky`.
- **Model dostává materiál po úsecích do 8 000 znaků** místo celého tématu
  naráz; úseky se vybírají rovnoměrně po tématu, další dogenerování bere jiné
  části a náhrada otázky vzniká z téže pasáže jako původní.

- **Skládání testu se vykresluje jen jednou.** Dřív byla v stránce zároveň
  úzká i široká podoba a jedna se schovávala, čímž vznikala zdvojená `id`
  filtrů a zdvojené ovládací prvky.

- **Body u vygenerované otázky se drží školního rozsahu.** Model občas nabídl
  i 25 bodů za jednu otázku; hodnoty nad deset se nahradí výchozím bodováním
  podle typu. Ručně zadané body zůstávají bez omezení.
- **Dvojice u přiřazovacích otázek** se ve schématu popisují polem o dvou
  prvcích místo `z.tuple`. Z tuple vzniká JSON schéma, které Gemini odmítne.
- **Redesign rozhraní.** Knihovna se teď prochází ve třech sloupcích vedle
  sebe — předměty a ročníky, témata vybraného ročníku a obsah tématu —, takže
  učitelka vidí souvislosti a nemusí se proklikávat zpátky. Skládání testu se
  rozpadlo na banku otázek, hrubý náhled stránky, který se skládá přímo v
  prohlížeči, a osnovu testu, kterou lze přeskládat přetažením. Sjednotil se i
  vzhled navigace a lišt oproti ploše s obsahem, takže je na první pohled
  jasné, kde je člověk v aplikaci a kde už pracuje s daty.
