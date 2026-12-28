# TestMaker

Nástroj pro učitele: z výukových materiálů vytvoří banku otázek a poskládá z nich
písemku do PDF na A4.

Postup je jednoduchý: vyber si třídu → vyber téma → naimportuj materiály nebo nech si
generovat otázky → upravuj je → poskládej test → stáhni PDF.

## Uspořádání aplikace

Aplikace začíná **Přehledem**: pole pro asistenta, počty vlastní práce a poslední
testy. Na záložce **Ročníky** jsou třídy (ročníky v jednotlivých předmětech)
seskupené podle předmětu. Každá třída má vlastní stránku se **seznamem témat**, kde se všechno
dělá: nahrávají se materiály, generují otázky, upravují se a vybírají do testů.

## Co umí

- **Asistent.** Na Přehledu stačí napsat, jaký test je potřeba. Asistent vezme
  hotové otázky z banky, chybějící nechá dopsat a otevře soukromý návrh
  v editoru. Umí vyjít i z dřívějšího vlastního testu („podobný jako poslední,
  ale na téma ptáci"): převezme jeho stavbu, otázky dá jiné. Potřebuje
  nastavený model (`AI_MODELS`).
- **Úprava testu pomocí AI.** V editoru se napíše, co změnit; vznikne návrh
  s porovnáním staré a nové otázky a do testu jde jen to, co učitel potvrdí.
- **Import celé složky.** Text z PDF, prezentací (PPTX, ODP), dokumentů (ODT, DOCX),
  HTML i prostého textu se vytáhne přímo v prohlížeči. Na server jde jen text,
  ne soubory, takže velikost ani počet nevadí. Import lze spustit ze záložky
  Ročníky (Hromadný import) nebo přímo v tématu.
- **Skupiny materiálů.** Soubory patřící k téže lekci se spojí do jedné skupiny
  a otázky se generují ze všech naráz — jeden soubor na písemku obvykle nestačí.
  Skupinu lze přejmenovat, sloučit s jinou nebo z ní soubor vyjmout.
- **Rozpoznání téhož obsahu.** PDF vytištěné z prezentace nese stejný text jako
  ta prezentace; slabší kopie se označí a do generování nevstupuje.
- **Deset typů otázek.** Volná odpověď, krátká odpověď, výběr jedné i více
  možností, pravda/nepravda, doplňování do textu, přiřazování dvojic, řazení,
  doplňovací tabulka a popis obrázku. Učitel může kteroukoli upravit nebo napsat
  vlastní, včetně tabulek jako přílohy otázky.
- **Lehčí a těžší verze.** Z karty otázky jde jedním tlačítkem vytvořit lehčí
  nebo těžší verzi téže otázky (originál zůstává, verze se na něj naváže),
  a stejně tak v editoru testu vzniká lehčí nebo těžší kopie celé písemky se
  všemi položkami přeobtížněnými naráz.
- **Skládání testu napříč knihovnou.** Do jednoho testu jdou otázky z různých
  témat, ročníků i předmětů — hodí se na čtvrtletky a opakování z loňska. Test
  má vlastní strukturu: nadpisy částí, pokyny, zalomení stránky, libovolný počet
  otázek.
- **Další písemky z jedné.** V editoru testu vznikne bez umělé inteligence
  opravná písemka (stejná témata, body i obtížnost, jiné otázky) nebo pracovní
  list na procvičení. Novou písemku jde sestavit podle zadání: počet otázek,
  body nebo čas, od lehčích po těžší, a kteroukoli otázku hned vyměnit.
- **Upravené zadání pro žáka** s podpůrnými opatřeními: větší písmo, víc místa,
  vynechané úlohy. Čísla úloh zůstávají, klíč je společný a volba se neukládá.
- **Výsledky třídy.** Zapíšou se jen počty chybujících u jednotlivých úloh,
  žádná jména. Aplikace ukáže, co třída neumí, nabídne procvičení a u otázek
  v bance drží úspěšnost.
- **Výstupy RVP.** Ročník může mít seznam výstupů ze školního vzdělávacího
  programu; přes přiřazená témata je vidět, co ještě nemá žádnou otázku.
- **PDF na A4.** Hlavička se jménem a třídou, body u otázek, klíč správných
  odpovědí a varianty A/B s přeházeným pořadím. Test může být i bez známek —
  pak se body ani políčko na známku netisknou.
- **Šablony jako nastavení.** Vzhled testu je uložený jako data, ne jako kód.
  Náhled šablony je skutečná stránka PDF z téhož rendereru, který dělá i hotový
  test.
- **Barvy a logo školy.** Správce je nastaví jednou a použijí je šablony „Barvy
  školy" pro písemky i pracovní listy.

## Rychlý start

```bash
pnpm install
cp apps/web/.env.example apps/web/.env.local   # doplň klíč k modelu (viz níž)
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Aplikace běží na http://localhost:3000. Materiály naimportuj na stránce
**Import materiálů**, nebo z disku:

```bash
pnpm --filter @testmaker/web import:local ../../sources
```

Bez klíče k modelu aplikace funguje dál, jen se generování otázek skryje
a stránka tématu i **Správa** vysvětlí, co v `.env.local` chybí.

### Model pro generování

Model se nastavuje jedinou proměnnou `AI_MODELS` v `apps/web/.env.local`
(vzor je v `apps/web/.env.example`): žebříček položek `poskytovatel:model`
oddělených čárkou, v pořadí, v jakém se zkoušejí. Bez `AI_MODELS` se použije
`google:gemini-flash-latest`.

| Poskytovatel | Předpona | Klíč | Kde ho vzít |
| --- | --- | --- | --- |
| Google Gemini | `google:` | `GOOGLE_GENERATIVE_AI_API_KEY` | Google AI Studio → API keys |
| OpenRouter | `openrouter:` | `OPENROUTER_API_KEY` | https://openrouter.ai/keys |
| Anthropic | `anthropic:` | `ANTHROPIC_API_KEY` | Anthropic Console (API klíč) |

Položka, ke které chybí klíč, se přeskočí; bez jediné použitelné položky se
generování v rozhraní skryje. Doporučené nastavení zdarma — Gemini a jako
záloha jeho lehčí varianta, která má vlastní denní limit:

```bash
GOOGLE_GENERATIVE_AI_API_KEY=…
AI_MODELS=google:gemini-flash-latest,google:gemini-flash-lite-latest
```

Bezplatným tarifům dochází denní limit. Když se to stane uprostřed generování,
pokračuje se dalším modelem v žebříčku. Přepíná se po dávce, ne po tématu:
otázky, které už jsou uložené, zůstávají a zbytek dogeneruje další model.
Vyčerpaný model se do konce běhu přeskakuje. U chyby, která není na opakování
(chybný klíč, zrušený model), se další model nezkouší. Když dojde celý
žebříček, generování skončí českou hláškou a to, co vzniklo, zůstává v tématu.

Placený model se zapojí jedině tím, že ho na konec žebříčku sám napíšeš
a dáš k němu klíč — nic se na placeného poskytovatele nepřepne samo. U
OpenRouteru poznáš modely zdarma podle `:free` na konci názvu (dvojtečka
v názvu modelu nevadí, za poskytovatele se bere jen první slovo); nabídka se
mění, aktuální je na https://openrouter.ai/models?q=free.

Anthropic funguje jen s API klíčem z Console. Předplatné Claude Max mimo
Claude Code nefunguje — otázky přes předplatné se píšou v Claude Code (viz
níž).

Staré proměnné `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_AUTH_TOKEN` a `OLLAMA_*`
aplikace už nečte; když je v `.env.local` najde, řekne to ve Správě.

Kvalita se mezi modely liší, proto je v hlášce po doběhnutí vidět, když se
v jednom tématu modely míchaly. Hromadné generování bere žebříček z prostředí,
nebo z přepínače:

```bash
pnpm --filter @testmaker/web generate:bulk -- --all --target 10 \
  --models google:gemini-flash-latest,google:gemini-flash-lite-latest
```

### Jak generování s materiálem pracuje

Model nedostává celé téma naráz: materiály se dělí na úseky do 8 000 znaků
(pár stran) a z každého úseku vznikne dávka otázek. Úseků se bere jen tolik,
kolik je potřeba dávek, rovnoměrně po celém tématu, a každé další
dogenerování sáhne po jiných částech. Náhrada jedné otázky vzniká z téže
pasáže, ze které byla původní otázka.

Každá otázka musí doslova citovat větu z materiálu (`evidence`). Otázka, jejíž
citace se v materiálu nenajde, se zahodí — model si ji nejspíš vymyslel.
Model generuje jen typy, které zvládá spolehlivě: výběr jedné možnosti,
pravda/nepravda a krátkou odpověď. Ostatní typy zůstávají na ručním psaní
nebo na Claude Code.

Velikost úseků, počet otázek na volání a další čísla jsou na jednom místě
v `packages/core/src/ai/settings.ts`.

### Otázky z Claude Code (`/otazky`)

S předplatným Claude jde otázky napsat v Claude Code:

1. Na stránce tématu klikni na **Stáhnout materiály** — stáhne se text
   všech materiálů s hlavičkou (předmět, ročník, otázky, které už v tématu
   jsou).
2. V Claude Code spusť `/otazky` a dej mu cestu k souboru. Claude si vypíše
   táž pravidla, podle kterých generuje aplikace
   (`pnpm --filter @testmaker/web otazky:pravidla "<ročník>"`), napíše otázky
   do `<soubor>.otazky.json` a zkontroluje je stejně jako aplikace
   (`otazky:over`).
3. Soubor nahraj na stránce tématu tlačítkem **Nahrát otázky**. Co neprojde
   kontrolou (tvar, citace, duplicita), aplikace vypíše s důvodem.

Skriptům předávej absolutní cesty — `pnpm --filter` je spouští ve složce
`apps/web`.

### Zkušební generování (`generate:try`)

Na srovnání modelů nebo změn v generování bez databáze:

```bash
pnpm --filter @testmaker/web generate:try /absolutní/cesta/tema.txt "6. ročník" "Přírodopis" "Houby" 10
```

Vstupem je soubor z tlačítka **Stáhnout materiály**; výsledek se zapíše vedle
něj jako `tema.otazky.md` se zaškrtávátky k ručnímu hodnocení.

Generování otázek běží v pozadí — fronta se zpracuje, dokud je aplikace otevřená
v prohlížeči. Plánovač na Vercelu nepoužíváme: bezplatný tarif (Hobby) pouští cron
nejvýš jednou denně, a rozvrh po minutě v `vercel.json` shodí build. Hromadné
generování proto běží u majitele na počítači:

```bash
pnpm --filter @testmaker/web generate:bulk
```

Při self-hostingu (Synology apod.) můžete frontu pohánět naplánovaným příkazem;
endpoint pouští dovnitř sdílené tajemství `CRON_SECRET`:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<adresa>/api/jobs/run
```

## Účty a role

Každá škola má vlastní knihovnu, účty i písemky; do cizí školy nikdo nevidí.
Knihovna (předměty, ročníky, témata, materiály a otázky) je v rámci školy
**společná**; **písemky a hlavolamy patří té, kdo je
vytvořila** — cizí se nezobrazí ani nevytisknou, dokud je autorka nenasdílí.

| Role | Co smí |
| --- | --- |
| `ucitelka` | všechno s obsahem: import, generování, testy, hlavolamy |
| `spravce` | navíc účty, zálohy školy, záznam událostí a chyb; jako jediný smí mazat předmět, ročník a téma |
| `nahled` | jen čte a tiskne |
| `administrator` | nad školami: zakládá je a upravuje v **Administraci**, přepíná se mezi nimi v liště a v každé smí všechno včetně soukromých písemek a hlavolamů |

Správce si ve **Správě** upraví i svou školu: název, doménu Google a to, jestli
se nové účty z domény evidují ke schválení. Roli `administrator` přiděluje
jedině skript níže — v aplikaci se nenabízí, takže se na ni uniklý účet
správce nepovýší. Co administrátor udělá v cizí škole, má v záznamu událostí
té školy štítek „Administrátor".

Přihlašování zapíná proměnná `AUTH_SECRET`. Lokálně (`pnpm dev`) se bez ní
běží bez přihlášení pod výchozím účtem ze seedu; v nasazení na Vercelu se
aplikace bez tajemství neotevře nikomu a odpoví 503 s vysvětlením, co doplnit,
aby se veřejná adresa omylem nespustila dokořán.

Účty zakládá správce v sekci **Správa**. Úplně prvního správce (a kdykoli
později odemčení účtu, do kterého se nikdo nedostane) vyřídí skript:

```bash
pnpm --filter @testmaker/web uzivatel -- --email jana@skola.cz --jmeno "Jana" --role spravce
pnpm --filter @testmaker/web uzivatel -- --email ja@skola.cz --role administrator
pnpm --filter @testmaker/web uzivatel -- --email eva@jina.cz --skola jina-skola --role spravce
pnpm --filter @testmaker/web uzivatel -- --vypis
```

Nový účet vznikne ve škole podle `--skola` (slug nebo id, vypíše je
`--vypis`), bez něj v nejstarší. Změna role skriptem účet odhlásí ze všech
zařízení.

Heslo se nepíše do příkazu, ale zadává se po spuštění; když se nezadá,
vygeneruje se a vypíše. Nově založený účet si heslo při prvním přihlášení
změní — to, co správce nadiktoval, zná zbytečně někdo druhý.

### Přihlášení přes Google

Učitelé mívají školní účty Google; přihlášení jde zapnout vedle hesla, ne
místo něj. Potřebuje proměnné `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`GOOGLE_REDIRECT_URI` a doménu školy (nastaví ji správce ve Správě,
případně `GOOGLE_HD` pro jedinou školu). Jedna doména patří nejvýš jedné
škole. Bez `GOOGLE_CLIENT_ID` se tlačítko na přihlašovací
stránce vůbec nenabídne.

V Google Cloudu: nový projekt → *OAuth consent screen* typu **Internal**
(školní Workspace; pak není potřeba ověřování aplikace) → rozsahy jen
`openid email profile` → *Credentials* → *OAuth client ID* typu **Web
application** → mezi *Authorized redirect URIs* patří
`https://<adresa>/api/prihlaseni/google/zpet` a pro vývoj
`http://localhost:3000/api/prihlaseni/google/zpet`.

Účet z cizí domény se odmítne vždy. Účet ze správné domény, který v aplikaci
ještě není, se podle nastavení školy buď odmítne s odkazem na správce (výchozí),
nebo se zaeviduje jako čekající a přihlásí se, až mu správce přidělí roli.
Náhledová nasazení na Vercelu mají pokaždé jinou adresu a Google vyžaduje
přesnou shodu — tam se přihlašuje heslem.

## Uspořádání

| Balíček | Obsah |
| --- | --- |
| `apps/web` | Next.js aplikace, API, databáze, migrace |
| `packages/core` | Doménová logika: schémata otázek, extrakce textu, prompty, vykreslení PDF |
| `packages/ui` | Sdílené React komponenty a design tokeny |

Doménová logika záměrně nezávisí na Next.js, aby ji mohl použít i pozdější
agent nebo CLI.

## Technologie

Next.js 16, React 19, TypeScript, Tailwind CSS 4, Drizzle ORM nad SQLite
(lokálně soubor, v provozu Turso), Vercel AI SDK se žebříčkem modelů
(Google Gemini, OpenRouter, Anthropic), `@react-pdf/renderer` pro PDF.

## Příkazy

| Příkaz | Co dělá |
| --- | --- |
| `pnpm dev` | Vývojový server nad ostrou `local.db` |
| `pnpm dev:sandbox` | Vývojový server na :3200 nad zahoditelnou `dev.db` s přihlašováním; účty viz `apps/web/scripts/dev-sandbox.ts` (`--reset` postaví databázi znovu) |
| `pnpm build` | Produkční build |
| `pnpm test` | Testy |
| `pnpm typecheck` | Kontrola typů |
| `pnpm db:migrate` | Migrace databáze |
| `pnpm db:seed` | Vestavěné šablony a vývojový účet |
| `pnpm --filter @testmaker/web db:vycistit` | Smaže celou databázi a založí čistou s první školou a administrátorem (viz níž) |
| `pnpm --filter @testmaker/web uzivatel` | Založení a odemčení účtu z příkazové řádky |
| `pnpm db:studio` | Prohlížeč databáze |
| `pnpm --filter @testmaker/web push:remote` | Přenos knihovny do produkce (viz níž) |
| `pnpm --filter @testmaker/web generate:try` | Zkušební generování ze souboru bez databáze |
| `pnpm --filter @testmaker/web otazky:over` | Kontrola souboru s otázkami z Claude Code |

## Nasazení

Projekt cílí na Vercel (bezplatný tarif Hobby). Ve Vercelu nastav proměnné
prostředí:

| Proměnná | K čemu |
| --- | --- |
| `DATABASE_URL` | Turso, `libsql://…` |
| `DATABASE_AUTH_TOKEN` | token k Tursu |
| `AUTH_SECRET` | podpis přihlašovací cookie, `openssl rand -hex 32`; bez něj se nasazení neotevře |
| `GOOGLE_CLIENT_ID` | volitelně, přihlášení školním účtem Google |
| `GOOGLE_CLIENT_SECRET` | k témuž |
| `GOOGLE_REDIRECT_URI` | `https://<adresa>/api/prihlaseni/google/zpet` |
| `GOOGLE_HD` | doména školních účtů, např. `zsnekde.cz` |
| `BLOB_READ_WRITE_TOKEN` | volitelně, úložiště originálů materiálů (Vercel Blob, soukromý přístup); doplní ho Vercel sám po připojení Blob úložiště k projektu. Bez něj se ukládá jen přečtený text a „Stáhnout originál“ se nenabízí |
| `APP_URL` | volitelně, adresa aplikace pro odkazy na tisk (např. vlastní doména); bez ní se vezme adresa, na kterou přišel požadavek |
| `BREVO_API_KEY` | volitelně, odesílání odkazu na tisk e-mailem (Brevo); bez něj tlačítko „Poslat mi odkaz e-mailem“ chybí a dialog vysvětlí proč |
| `MAIL_FROM` | adresa odesílatele ověřená v Brevu; bez ní se e-mail neposílá |
| `MAIL_FROM_NAME` | volitelně, jméno odesílatele; výchozí „TestMaker“ |

Odkaz na tisk platí 7 dní a podepisuje se `AUTH_SECRET` — změnou tajemství
přestanou platit všechny vydané odkazy. Odkaz přestane platit i tehdy, když je
účet autorky zablokovaný; skrytí testu před kolegyněmi ho nezruší. E-mail přes Brevo zapneš takto:
1. Založ si účet na brevo.com (bezplatný tarif stačí).
2. V **Senders, Domains & Dedicated IPs** přidej a ověř adresu odesílatele — tu dej do `MAIL_FROM`.
3. V **SMTP & API → API keys** vytvoř klíč a dej ho do `BREVO_API_KEY`.

Pořadí při prvním nasazení je závazné, jinak se dovnitř nedostane nikdo:
migrace (`pnpm db:migrate` proti Tursu) → založení prvního správce skriptem
`uzivatel` proti téže databázi (v prázdné databázi se zeptá i na název první
školy) → nasazení kódu → správce doplní učitelky.

Čistá databáze vzniká jedinou migrací `apps/web/drizzle/0000_zaklad.sql`, bez
pomocných tabulek a bez dat. Starší řada jednadvaceti migrací je ve složce
`apps/web/drizzle-historie`; databázi, která jí prošla (`local.db`, první
Turso), `pnpm db:migrate` převede sám: dotáhne zbylé staré migrace, tabulky
s odlišným schématem přestaví do tvaru základu, zahodí pomocné tabulky
`migration_00xx_*` a data nechá, jak jsou. Když by převod musel domýšlet
data (chybějící nebo přebývající sloupec), nic nezmění a vypíše rozdíly.
U souboru se před každou čekající migrací udělá záloha vedle něj
(`local.db.pred-migraci-…`).

Úplně nové nasazení s prázdným Tursem bez mazání databáze v Tursu: workflow
[`.github/workflows/vycistit-databazi.yml`](.github/workflows/vycistit-databazi.yml)
(spouští se jen ručně). Zálohu celé databáze uloží k běhu jako artefakt, databázi
smaže, pustí migrace a založí první školu a administrátora s výchozím heslem
z tajemství `ADMIN_HESLO` (aspoň 10 znaků), které se musí při prvním přihlášení
změnit. Jako potvrzení chce jméno databáze (`libsql://<jméno>.turso.io`).
Lokálně totéž `db:vycistit`, viz hlavička `apps/web/scripts/vycistit-databazi.ts`.

Nebo ručně: `turso db destroy <jméno>` a
`turso db create <jméno>` (nebo nová databáze a nový token do Vercelu
i do GitHubu), pak pořadí výše.
Proměnnou `APP_PASSWORD` ze starého přihlašování jedním heslem lze po nasazení
smazat, nic už nedělá.

Generování otázek zatím běží lokálně, proto `AI_MODELS` ani klíče k modelům
v nasazení nastavené být nemusí; `CRON_SECRET` taky ne, plánovač na Hobby tarifu neběží.

Schéma databáze i vestavěné šablony vyřídí po každém pushi do `main` workflow
[`.github/workflows/migrate.yml`](.github/workflows/migrate.yml) (migrace
a `pnpm db:seed`). Potřebuje tajemství `TURSO_DATABASE_URL` a `TURSO_AUTH_TOKEN`
v nastavení repozitáře.

## Přenos knihovny do provozu a záloha

Knihovna vzniká na počítači a generování otázek trvá hodiny — na server se
proto nepřenáší jen aplikace, ale i hotový obsah. Cesty jsou dvě a každá je na
něco jiného.

### 1. Z počítače do produkce (jedním během)

Skript čte lokální SQLite a zapisuje **přímo do Tursa**, databáze do databáze.
Nejde přes aplikaci, takže se ho netýká strop 4,5 MB na požadavek ani časový
limit funkce; 268 materiálů s plnými texty projde jedním během za pár vteřin.

Co nastavit (do prostředí, ne do `.env.local` — jsou to přístupy k produkci):

| Proměnná | K čemu |
| --- | --- |
| `TARGET_DATABASE_URL` | cílová databáze, `libsql://…` (`turso db show <jméno> --url`) |
| `TARGET_DATABASE_AUTH_TOKEN` | token k ní (`turso db tokens create <jméno>`) |
| `SOURCE_DATABASE_URL` | zdroj; nepovinné, bez něj `file:./local.db` |

Cíl se schválně nebere z `DATABASE_URL`: ta míří na zdroj a kdyby se z ní bral
i cíl, stačilo by zapomenout jednu proměnnou a knihovna by přepsala sama sebe.

Nejdřív nanečisto — vypíše, co je ve zdroji a co v cíli, a nezapíše nic:

```bash
export TARGET_DATABASE_URL=libsql://…
export TARGET_DATABASE_AUTH_TOKEN=…
pnpm --filter @testmaker/web push:remote
```

Když čísla sedí, tentýž příkaz s `--zapsat`:

```bash
pnpm --filter @testmaker/web push:remote -- --zapsat
```

Přenáší se předměty, ročníky, témata, materiály i s texty, přílohy, otázky,
hlavolamy, šablony, testy a jejich položky se zmrazenými otázkami — v tomhle
pořadí, aby každá položka našla to, pod co patří. Fronta generování (`generation_jobs`)
se nepřenáší: je to pracovní stav jednoho počítače, ne obsah knihovny.

Schéma v cíli si skript nevyrábí — migrace tam pouští workflow
[`migrate.yml`](.github/workflows/migrate.yml) po pushi do `main`. Když tabulky
chybí, skript to řekne a nic nezkusí.

**Jak ověřit, že se data přenesla.** Na konci běhu je tabulka „zdroj / cíl /
posláno“; obě první čísla musí souhlasit. Kdo chce vidět na vlastní oči i
obsah, otevře nasazenou aplikaci a podívá se na knihovnu a na stránku
**Záloha**, kde jsou tytéž počty.

**Když se běh přeruší v půlce** (spadne síť, zavře se notebook), nic se
nerozbije: zapisuje se `insert … on conflict(id) do update`, takže se stejný
příkaz prostě spustí znovu. Co už v cíli je, se srovná, co chybí, doplní se,
a nic se nezdvojí. Ze stejného důvodu slouží skript i k pozdější
dosynchronizaci, když na počítači přibudou další otázky.

Zbývá jediná ruční situace: když někdo mezitím založil **v produkci** položku
téhož jména (například předmět „PŘÍRODOPIS“), ale s jiným `id`, sloučit je
podle jména nejde. Skript takový řádek pojmenuje a řekne, že je potřeba jednu
ze dvou položek přejmenovat a spustit přenos znovu.

### 2. Záloha a obnova pro učitelku

V aplikaci je stránka **Záloha**:

- **Stáhnout zálohu** uloží celou knihovnu do jednoho souboru JSON
  (`testmaker-zaloha-2026-09-18.json`). Odpověď odtéká postupně, takže se na ni
  strop 4,5 MB nevztahuje — dnešní knihovna dá přes 3 MB a bude přibývat.
- **Obnovit ze zálohy** soubor nejdřív jen přečte a vypíše, co v něm je;
  teprve druhé kliknutí zapisuje. Soubor krájí prohlížeč a posílá ho po
  dávkách, protože na nahrávání strop platí.

Obnova je **sloučení, ne výměna**: co má stejné `id`, se přepíše podobou ze
zálohy, co v knihovně chybí, se doplní, a nic se nemaže. Tentýž soubor jde
nahrát dvakrát, aniž by cokoli přibylo dvakrát.

Záloha patří škole, která ji stáhla. Na témže serveru ji **nejde nahrát do
jiné školy**: položky mají v celé databázi jediné `id`, a kdyby se zapsaly pod
druhou školou, první by o ně přišla. Obnova to odmítne hláškou a nezapíše nic.
Do prázdné školy na jiném serveru se záloha přenést dá.

Co je v plánu dál, popisuje [ROADMAP.md](ROADMAP.md). Historie změn je
v [CHANGELOG.md](CHANGELOG.md).
