# Pokyny pro práci na TestMakeru

Nástroj pro učitele základní školy: z výukových materiálů vzniká banka otázek
a z ní tisknutelná písemka. Uživatelkou je učitelka, ne vývojář — chybové hlášky
i texty v rozhraní jsou česky a popisují, co s tím dělat.

## Uspořádání

- `apps/web` — Next.js aplikace (App Router), API, schéma databáze, migrace.
- `packages/core` — doménová logika bez závislosti na Next.js: schémata otázek,
  extrakce textu, prompty pro model, vykreslení PDF. Sem patří všechno, co by
  měl umět použít i budoucí agent nebo CLI.
- `packages/ui` — sdílené React komponenty a design tokeny.

## Design systém

Vzhled celé aplikace drží pohromadě `packages/ui`. Design tokeny (barvy, tvary,
tloušťky) žijí v `packages/ui/src/styles.css` a odtud se importují do webu —
nová barva se nepřidává napřímo v komponentě, ale jako token tady, jinak vzniknou
v aplikaci dvě různá zelená a nikdo nepozná, které je to „správné".

Pracovní listy mají v rozhraní vlastní barvu `--color-worksheet` (ikona
`KindMark`, tečka v liště, proužek u řádku, podklad sestavování), aby se
nepletly s písemkami.

Značková zelená se jmenuje `--color-brand`, ne `accent`. Jméno `accent` patří
shadcn/ui a znamená u něj jen tiché podbarvení plochy při najetí myší — kdo si
ta dvě jména splete, zezelenají mu všechna najetí myší v aplikaci.

Komponenty v `packages/ui/src/ui/` pocházejí z shadcn/ui, ale jakmile jednou
proběhnou přes `shadcn add`, jsou to soubory v tomto repozitáři jako kterékoli
jiné — commitují se, upravují se, nikdo je znovu negeneruje samovolně. Nad nimi
stojí doménové komponenty (`AppShell`, `ThreePane`, `NavList`, `StatRow`,
`EmptyState`, `QuestionPreview`), které skládají vzhled aplikace
z těchto základních dílů.

Nadpis stránky má třídu `ui-page-title`, nadpis karty nebo části
`ui-section-title`; vlastní velikost ani tučnost se u nich nenastavuje.

Tmavý režim je jen druhá sada hodnot týchž tokenů (`:root.dark` ve stejném
souboru). Komponenty o něm nevědí a nikdy nesmějí mít barvu natvrdo — kdo
napíše `bg-white`, rozsvítí v tmavém režimu bílou díru. Variantu `dark:`
řídí třída na kořenovém elementu, ne nastavení systému, aby ji přepínač
v liště mohl přebít.

Rozhraní rozlišuje dva důrazy podle toho, jestli plocha patří k navigaci/lištám,
nebo k obsahu samotnému: třída `surface-chrome` na navigačních plochách a
`surface-content` na obsahových. Nad svou oblastí přepisují sílu popisků a
poloměr rohů; komponenty samy o důrazu nevědí a vždy sahají po týchž
proměnných (`--label-weight`, `--text-strong` apod.), takže stačí obalit
plochu správnou třídou.

Po každém dalším spuštění `pnpm dlx shadcn add …` v `packages/ui` je nutná
ruční oprava: CLI generuje importy s aliasem `@/…` (např. `from "@/ui/button"`,
`from "cn"`), ale tenhle alias se v `apps/web` rozřeší proti aplikaci, ne proti
balíčku — `packages/ui` se totiž do Next.js vtahuje přes `transpilePackages`,
takže `@/*` z jeho zdrojáků čte cesty `apps/web/src/*`. Po každém přidání
komponenty proto přepiš `from "@/ui/<název>"` na `from "./<název>"` a
`from "cn"` na `from "../cn"` (naše vlastní implementace nad `clsx` a
`tailwind-merge`) a ověř `grep -rn 'from "@/'` a `grep -rn 'from "cn"'` v
`packages/ui/src/ui/`, že nic nezbylo.

## Pravidla

**Jazyk.** Identifikátory (funkce, proměnné, typy, názvy souborů) i komentáře
v kódu jsou anglicky — nikdy česky. Commity se píší anglicky podle
Conventional Commits. Česky zůstávají jen data uložená v databázi (hodnoty
jako `pracovni_list`, `ucitelka`), cesty v adresách (`/listy`, `/sprava`)
a texty pro model v `packages/core/src/ai/prompts/`.

**Texty rozhraní jsou v překladech.** Každý text, který uvidí uživatel
(rozhraní, toasty, chyby z API i z core, popisky v PDF), žije v
`packages/core/src/i18n/locales/cs/<jmenný prostor>.json` a čte se přes `t()`
z `@testmaker/core/i18n` (i18next). V kódu se český text natvrdo nepíše.
`t()` se volá v místě použití, ne v konstantě na úrovni modulu — jinak by
pozdější přepnutí jazyka nefungovalo. Klíče jsou typované, překlep shodí
`pnpm typecheck`. Množné číslo přes klíče `_one`, `_few`, `_other`.
Zatím jen čeština; další jazyk = nová složka `locales/<jazyk>`.

**Knihovny místo ručního kódu.** Data a časy přes `@testmaker/core/dates`
(dayjs, česky, vždy v pásmu Europe/Prague). Načítání v prohlížeči a dotazování
v intervalu přes TanStack Query (`lib/query.tsx`, klíče a načítací funkce
v `lib/queries.ts`), ukládání přes `useMutation`. Tabulky přes `DataTable`
z `packages/ui` (TanStack Table v9). Formuláře přes react-hook-form se zod
schématem; pole s `register()` dostanou i `defaultValue`, jinak je server
vykreslí prázdná. Stav sdílený napříč stránkami přes zustand (košík otázek).
Zdržení psaní přes `use-debounce`. Texty přes i18next (viz níže).

**Schémata.** Tvar otázky, šablony i testu určuje zod v `packages/core/src/schema`.
Databáze i model se řídí týmž schématem; nikde se nezavádí druhá definice téhož.

**Šablony jsou data.** PDF vykresluje jeden generický renderer řízený
`TemplateConfig`. Nový vzhled se přidává jako nastavení, ne jako nová komponenta.
Šablona má `kind` (písemka / pracovní list — sestavování nabízí jen šablony
svého druhu) a `theme` (barvy, zaoblení, pásové nadpisy, čísla v kolečku,
dekorace okrajů). Výchozí `theme` je černobílá písemka; barvy tématu jsou
data šablony a tisknou se, proto smějí být na papíře i v náhledu přímo.
Dekorace kreslí PDF i náhled z jednoho seznamu `pdf/decorations.ts`.

**Vzhled školy je nastavení, ne nová šablona.** Dvě barvy a logo zadá správce ve
Správě → Vzhled (`schools.look`, tvar `schoolLookSchema`). Do šablon označených
`schoolLook` je dosadí jedině `applySchoolLook()` při načtení v `lib/templates.ts`,
takže PDF, Word i náhled dostanou hotový `config` a o škole nevědí. Dokud škola
vzhled nemá, šablony se nenabízejí; test, který je už používá, se vytiskne
černobíle. Ovládání aplikace barvy školy nepřebírá: značková zelená znamená
i správnou odpověď. Logo je v tabulce `assets` a hlídá ho i denní úklid
nepoužitých obrázků.

**Vykreslení PDF patří do core.** `renderTestToBuffer` v `packages/core/src/pdf/node.ts`
provádí registraci fontů i render nad touž instancí `@react-pdf/renderer`.
Volat `renderToBuffer` z aplikace znamená druhou instanci a nenačtené fonty.

**Word je druhý výstup týchž dat.** `renderTestToDocx` v `packages/core/src/docx`
staví ze zadání pro žáky upravitelný dokument (odstavce a tabulky, žádný obrázek
stránky) přímo nad `jszip`, bez další knihovny. Pořadí položek, číslování
a rozměry bere z `pdf/layout.ts` stejně jako PDF — co se změní na papíře, musí se
změnit i tam. Vyplněná verze, klíč, dekorace okrajů a patička ve Wordu nejsou.

**Prezentace skládají komponenty nad daty.** `renderDeck` v `packages/core/src/slides`
bere obsah (`schema.ts`, bez vzhledu, s limity délky podle místa na snímku)
a vzhled školy (`DeckTheme`: barvy, písma, logo). Nová škola je nové nastavení,
ne nová komponenta; komponenty barvy jen jmenují z palety souboru, aby je šlo
změnit i v PowerPointu. Každý snímek nese `origin` (převzatý, aktualizovaný,
doplněný se zdrojem) a `droppedSlides()` hlídá, že se z původní prezentace nic
neztratilo. Zatím jen v core, aplikace je nenabízí.

**Extrakce textu běží v prohlížeči.** Na server se posílá jen text. Nikdy
neposílej originální soubory — jsou velké a limit požadavku na Vercelu je 4,5 MB.
Jediná výjimka jsou fotky (HEIC/JPEG/PNG nahrané samostatně, ne ve složce):
prohlížeč je zmenší podle `AI_SETTINGS.imageText` a pošle modelu k přepisu
(`/api/materials/image-text`); když model není nebo došly limity, přečte text
Tesseract přímo v prohlížeči. Zmenšená fotka pro model se nikde neukládá.

Druhá výjimka jsou originály materiálů: když je nastavený `BLOB_READ_WRITE_TOKEN`,
prohlížeč po uložení textu nahraje originální soubor (fotky taky) přímo do
soukromého úložiště Vercel Blob (`upload()` z `@vercel/blob/client`), nikdy
přes tělo požadavku na naše API. Server jen podepíše token pro jedno pevné
místo `materials/<škola>/<materiál>/<název>` (`/api/materials/[id]/original`,
limit `MAX_ORIGINAL_BYTES` v `lib/materials.ts`) a stahování jde zase přes tutéž
cestu s kontrolou školy — adresa blobu se do prohlížeče nedostane. Když
nahrání originálu selže, materiál zůstane uložený, jen bez originálu. Bez
tokenu vše funguje jako dřív a náhled textu taky.

Třetí výjimka jsou obrázky v otázkách (tabulka `assets`): prohlížeč je vyřízne
a zmenší podle `lib/assetRules.ts` a na server pošle jen výsledek (PNG nebo
JPEG, typ se pozná z obsahu). Čísla u „Popisu obrázku" se kreslí přímo do
obrázku při uložení, takže PDF, Word i náhled tisknou totéž; původní obrázek
zůstává v `sourceAssetId`, aby šla čísla posunout.

**Vzorce a měnící se čísla.** Zlomky a odmocniny jsou v textu otázky zapsané
jako `{1}/{2}` a `√{16}` (`packages/core/src/math/rich.ts`), indexy a mocniny
přímo znaky Unicode. Text otázky se proto nikde nevypisuje holý: v PDF přes
`MathText` z `pdf/`, v prohlížeči přes `MathText` z `packages/ui`, v jednořádkových
seznamech přes `plainMath()`. Čísla typu `calculation` doplňuje jedině
`withNumbers()` (volá ho `itemQuestion()`) a výsledek počítá aplikace vlastním
parserem `math/expression.ts` — nikdy `eval`, nikdy model.

**Předmět se pozná podle názvu.** `subjectProfile()` v `schema/subject.ts` řídí,
v jakém jazyce a s jakými pravidly model píše a jestli se nabízejí výpočty.
V databázi k tomu nic není.

**Asistent je jen jiný začátek.** Přehled (`/`, knihovna je na `/rocniky`) čte
větu učitelky přes `interpretTestBrief` — model jen vybírá čísla témat
z nabídky a vyplňuje parametry, meze hlídá server. Test pak skládá
`lib/assistant.ts` z banky a z běžného generování (`generateForTopic`) a uloží
ho najednou až na konci, soukromý; při chybě žádný test nevznikne. Výklad
z obecných znalostí smí model napsat jen po souhlasu učitelky a uloží se jako
materiál, takže i tyto otázky mají citaci; v testu dostanou `needsCheck`.
Z dřívějšího testu (`likeTestId`, jen vlastní, ne sdílený) se přebírá stavba,
nikdy otázky ani jejich verze.

**Test z podkladu.** Přílohu asistenta přečte prohlížeč jako každý materiál;
k výkladu zadání jde modelu jen název a začátek textu. Uloží se až po potvrzení
tématu (`place` v `/api/materials`, stejně pojmenovaný materiál se nepřepisuje)
a `materialIds` v plánu pak omezí text pro model i otázky z banky jen na ni;
otázka bez citace se do testu nedostane. Text materiálu je pro model jen
data: vkládá se do bloku, který nesmí jít zevnitř uzavřít.

**Úprava testu pomocí AI je jen návrh.** `lib/testEdit.ts` test nečte ani
nezapisuje: dostane id otázek z editoru, vrátí seznam změn a nové otázky uloží
do banky jako každé generování. Do rozpracovaného testu je vloží až potvrzení
v `AiEditDialog` a uloží je běžné Uložit se svými kontrolami. Text
zadání se nikde neukládá ani neloguje.

**Generuje se ze skupiny, ne ze souboru.** Vstupem generování je téma se všemi
svými materiály. Materiál označený jako duplicitní obsah se vynechává.

**Bez API klíče se nepadá.** Když generování není nakonfigurované, rozhraní ho
skryje a vysvětlí proč.

**Nastavení AI na jednom místě.** Model a pořadí modelů určuje jen `AI_MODELS`
v `.env.local` (`poskytovatel:model`, čárkou; poskytovatelé `google`,
`openrouter`, `anthropic`), klíče mají vlastní proměnné. Čísla generování
(velikost úseku, otázek na volání, limity) jsou v `packages/core/src/ai/settings.ts`,
texty pro model v `packages/core/src/ai/prompts/`, volání modelu se žebříčkem
v `packages/core/src/ai/ladder.ts`. Nová konstanta nebo prompt jinam nepatří.
Předplatné Claude Max se v aplikaci použít nedá; otázky přes něj vznikají
v Claude Code příkazem `/otazky` a nahrávají se do tématu jako soubor.

**Každý dotaz má rozsah.** Funkce v `apps/web/src/lib/*` berou jako první
parametr `Scope` (škola, uživatel, role) z `lib/user.ts` a doplňují ho do
podmínky (`inSchool()`, `ownedBy()`, `visibleTest()`). Knihovna a banka jsou
společné pro školu, písemky a hlavolamy patří své autorce — upravovat je smí
jen ona. Testy a pracovní listy jsou ale ve výchozím stavu sdílené se školou
(`visibility = 'skola'`: kolegyně je čtou, tisknou a kopírují); autorka je může
skrýt (`soukrome`), nebo sdílet k úpravám (`skola_uprava`: kolegyně je mohou
i upravit a uložit přes `editableTest()`, platí poslední uložení). Smazat,
změnit sdílení a poslat odkaz na tisk smí i tak jen autorka. Cizí věc se tváří
jako neexistující — vrací se `null` a 404, ne 403; z odpovědi nemá být poznat,
že vůbec je. Kontrola v `proxy.ts` je jen hrubé síto podle role, ne
bezpečnostní hranice: rozhoduje se vždycky až nad databází.

**Vydání PDF a evidence přístupů.** Chráněné PDF vzniká jen přes
`renderTestPdf` / `renderTestCopies` v `lib/editions.ts`: číslo vydání se
rezervuje (`pending`) a platným (`issued`) se stane až po vykreslení. Jestli
QR vydání eviduje přístupy, určuje vydání samo (`pdf_editions.protected`), ne
aktuální přepínač školy — vypnutí ochrany nesmí umlčet papíry, které už žáci
mají. Veřejná stránka `/vydani/[id]` smí tvrdit „zaznamenáno" až po potvrzení
serveru a nikdy neprozradí školu ani test. Evidence
nečte IP adresu a návštěvníky nerozlišuje (žádný otisk, cookies ani slučování
podle zařízení); limity jsou na vydání a na aplikaci. Záznamy starší než 180 dní maže
denní workflow `udrzba-databaze.yml`. Provoz a postup fyzického ověření tisku
jsou v `docs/ochrana-pdf.md`.

**Výsledky tříd jsou jen počty a jen pro autorku.** `lib/results.ts` ukládá,
kolik žáků v úloze chybovalo, nikdy jména. Zápis vidí jen ta, kdo ho udělala
(ani správce ne), v bance je pouze součet za školu od
`SUCCESS_SETTINGS.minPupils` žáků. `test_result_items.item_id` nemá cizí klíč
schválně: uložení testu položky maže a vkládá zpět pod stejným id. Upravené
zadání pro žáka (`pdf/adjust.ts`) se neukládá vůbec.

**Výstupy RVP vkládá škola.** Aplikace žádné texty výstupů nedodává a nic si
nedomýšlí. Otázky patří k výstupu přes téma (`topic_outcomes`), ne jednotlivě.

**Do brány se nesmí databáze.** `src/proxy.ts` běží v Edge runtime a smí
importovat jedině `lib/session.ts`, který sám nesahá na `@/db` ani na
`node:crypto`. Hlídá to `test/proxy-module.test.ts`; hesla patří do
`lib/password.ts`, který běží jen v Node.

## Ověřování

```bash
pnpm test        # testy v packages/core
pnpm typecheck
pnpm build
```

**Ruční ověřování nikdy nesahá na ostrou databázi.** Server na portu 3000 běží nad
`apps/web/local.db`, kde jsou skutečné materiály a otázky majitelovy manželky.
Pomocné skripty ani zkoušky v prohlížeči proti němu nespouštěj — dřívější běhy
tam nechaly devětadvacet zkušebních testů a jeden běh smazal dva skutečné
předměty. Vše ověřuj proti testovacímu serveru (port 3100, `apps/web/e2e.db`),
který si Playwright spustí sám.

Testy v prohlížeči (`cd apps/web && pnpm exec playwright test`) běží proti
vlastní databázi `apps/web/e2e.db` a vlastnímu serveru na portu 3100, nikdy
proti ostré `local.db`; databázi staví `apps/web/scripts/seed-e2e.ts`
(`pnpm --filter @testmaker/web e2e:db`, sama se postaví, když soubor chybí).

**Lokátory v e2e testech.** Ovládací prvky se hledají podle role a popisku
(`getByRole`, `getByLabel`) — odpovídají tomu, co vidí učitelka, a hlídají
přístupnost. Hlášky, karty, štítky a další části bez role dostanou
`data-testid` a hledají se přes `getByTestId`, ne přes `getByText`: přeformulování
textu nesmí shodit test.

Testy extraktorů a rozpoznávání duplicit používají skutečné soubory ve složce
`sources/`. Ta není v gitu; bez ní se tyto testy přeskočí.

Ručně psaná migrace, která mění schéma (ne jen data), musí dostat i svůj
snímek v `apps/web/drizzle/meta` — jinak `pnpm db:generate` porovnává proti
zastaralému základu a příští migrace by šla proti němu, ne proti tomu, co
je doopravdy v `local.db`. Po přidání migrace proto spusť `pnpm db:generate`
a ověř, že nehlásí žádnou změnu.

Čistá databáze vzniká jediným základem `apps/web/drizzle/0000_zaklad.sql`;
stará řada migrací je jen ve `drizzle-historie` pro převod starších databází
(`src/db/legacyMigrations.ts`) a pro testy tehdejších datových migrací. Do historie se
nic nepřidává. Migrace se pouští jen přes `pnpm db:migrate`, nikdy přes
`drizzle-kit migrate` — ten by převod obešel.

Změny ve vykreslení PDF ověřuj na vygenerovaném souboru, ne jen podle typů:

```bash
cd packages/core && RENDER_SAMPLES=1 pnpm exec vitest run test/render-samples.test.ts
```

Ukázky se uloží do `packages/core/test/tmp`.

## Čeho si všímat

- `sources/` má přes gigabajt a do gitu nepatří.
- Názvy souborů z macOS jsou v rozloženém tvaru a některé jsou poškozené ze
  ZIPu; obojí řeší `normalizePath` v `packages/core/src/extract/paths.ts`.
- Složky `~BROMIUM` obsahují jen několikasetbajtové zástupné soubory s příponou
  `.pdf`, ne skutečné dokumenty.
