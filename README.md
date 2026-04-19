# 📁 file-organizer

CLI-інструмент для аналізу, організації та очищення директорій від зайвих файлів.

## Встановлення

```bash
git clone <your-repo-url>
cd file-organizer
```

Додаткових залежностей немає — використовуються лише вбудовані модулі Node.js.

**Вимоги:** Node.js 18+

---

## Команди

### `scan` — аналіз директорії

Рекурсивно сканує директорію та виводить детальну статистику.

```bash
node file-organizer.js scan <directory>
# або
npm run scan -- <directory>
```

**Приклад:**
```bash
node file-organizer.js scan ~/Downloads
```

**Виводить:**
- Загальну кількість файлів та їх сумарний розмір
- Групування за розширеннями (топ-5 + інші)
- Розподіл файлів за віком (7, 30, 90+ днів)
- Топ-3 найбільших файли
- Найстаріший файл у директорії

---

### `duplicates` — пошук дублікатів

Знаходить файли з однаковим вмістом через SHA-256 хешування. Використовує `fs.createReadStream()` для ефективної роботи з великими файлами.

```bash
node file-organizer.js duplicates <directory>
# або
npm run duplicates -- <directory>
```

**Приклад:**
```bash
node file-organizer.js duplicates ~/Downloads
```

**Виводить:**
- Групи дублікатів з хешами та шляхами до файлів
- Витрачений простір для кожної групи
- Загальний обсяг "витраченого" місця на диску

---

### `organize` — сортування файлів

Копіює файли з вихідної директорії в цільову, розподіляючи по категоріях. Оригінальні файли **не видаляються**.

```bash
node file-organizer.js organize <source> --output <target>
# або
npm run organize -- <source> --output <target>
```

**Приклад:**
```bash
node file-organizer.js organize ~/Downloads --output ~/Organized
```

**Категорії:**
| Категорія | Розширення |
|-----------|-----------|
| Documents | .pdf, .docx, .doc, .txt, .md, .xlsx, .pptx, .odt, .rtf, .csv |
| Images    | .png, .jpg, .jpeg, .gif, .svg, .webp, .bmp, .tiff, .ico, .heic |
| Archives  | .zip, .rar, .tar, .gz, .7z, .bz2, .xz, .tgz |
| Code      | .js, .ts, .py, .java, .cpp, .c, .html, .css, .json, .xml, .sh, .rb, .go, .rs, .php |
| Videos    | .mp4, .avi, .mkv, .mov, .webm, .flv, .wmv, .m4v |
| Other     | всі інші |

**Особливості:**
- Файли ≥10 MB копіюються через streams (pipeline) для економії пам'яті
- Конфлікти назв вирішуються автоматично: `file.pdf` → `file(1).pdf` → `file(2).pdf`

---

### `cleanup` — видалення старих файлів

Знаходить файли старіші за вказану кількість днів. За замовчуванням працює в **dry run** режимі — лише показує список без видалення.

```bash
# Dry run (перегляд без видалення)
node file-organizer.js cleanup <directory> --older-than <days>

# Фактичне видалення
node file-organizer.js cleanup <directory> --older-than <days> --confirm
```

**Приклади:**
```bash
# Показати файли старіші за 90 днів (без видалення)
node file-organizer.js cleanup ~/Downloads --older-than 90

# Видалити файли старіші за 180 днів
node file-organizer.js cleanup ~/Downloads --older-than 180 --confirm
```

**Аргументи:**
- `--older-than <days>` — вік файлів у днях (за замовчуванням: 90)
- `--confirm` — виконати фактичне видалення (без цього прапора — dry run)

---

## Структура проєкту

```
file-organizer/
├── package.json          # Конфігурація проєкту та npm scripts
├── .gitignore
├── README.md
├── file-organizer.js     # Точка входу, парсинг аргументів, вивід
└── lib/
    ├── scanner.js         # Клас Scanner extends EventEmitter
    ├── duplicates.js      # Клас DuplicateFinder extends EventEmitter
    ├── organizer.js       # Клас Organizer extends EventEmitter
    └── cleanup.js         # Клас Cleanup extends EventEmitter
```

### Архітектура

Кожна команда реалізована як окремий клас, що наслідується від `EventEmitter`. Бізнес-логіка повністю відокремлена від виводу в консоль:

- **`lib/*.js`** — класи з подіями для відстеження прогресу
- **`file-organizer.js`** — підписка на події, відображення прогрес-бару та результатів

### Події (EventEmitter)

| Клас | Подія | Дані |
|------|-------|------|
| Scanner | `scan-start` | `{ directory }` |
| Scanner | `file-found` | `{ path, name, ext, size, mtime }` |
| Scanner | `scan-complete` | статистика |
| DuplicateFinder | `file-processed` | `{ processed, total }` |
| DuplicateFinder | `duplicates-found` | `{ duplicateGroups, totalWasted }` |
| Organizer | `dir-created` | `{ path, name }` |
| Organizer | `copy-start` | `{ source, target }` |
| Organizer | `copy-complete` | `{ processed, total }` |
| Organizer | `copy-error` | `{ source, error }` |
| Cleanup | `file-found` | `{ path, size, daysOld, mtime }` |
| Cleanup | `file-deleted` | `{ path, deleted, total }` |
| Cleanup | `cleanup-complete` | `{ deleted, freedSpace }` |

---

## npm Scripts

```bash
npm run scan -- ~/Downloads
npm run duplicates -- ~/Downloads
npm run organize -- ~/Downloads --output ~/Organized
npm run cleanup -- ~/Downloads --older-than 90 --confirm
```
