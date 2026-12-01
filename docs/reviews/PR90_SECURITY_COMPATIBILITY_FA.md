# PR90 — اصلاح محدود وابستگی Effect در کاندیدای محلی

Prisma و Client هر دو6.19.3 هستند. مسیر واقعی `pnpm why effect --prod`:
`@prisma/client → prisma → @prisma/config → effect`.
متادیتای Registry برای `@prisma/config@6.19.3`، Effect را دقیقاً3.21.0
می‌خواهد؛ بازهٔ SemVer باز نیست. نسخهٔ پایدار جدیدتری در شاخه6.x config
در زمان بررسی وجود نداشت. ارتقای عمدهٔ Prisma7 و تغییر راه‌اندازی Client
در دامنهٔ این ترمیم محدود نیست.

Advisory رسمی: https://github.com/advisories/GHSA-7589-6fvf-x4pw
نسخهٔ اصلاح‌شده3.22.1 است. Release رسمی، جایگزینی matcher خطی برای
TemplateLiteral دارای spanهای string را ثبت می‌کند:
https://github.com/Effect-TS/effect/releases/tag/effect%403.22.1

ابتدا Effect3.22.1 در Probe جدا نصب شد؛ بدون ویرایش override برنامه،
فقط resolution واردات Effect در Prisma Config همان process جایگزین شد.
CLI version، validate، generate، migrate deploy روی DB جدید و خالی و
migrate status سریالی موفق شدند. تلاش اولیهٔ Generate هم‌زمان با آزمون،
به DLL قفل‌شدهٔ Windows برخورد کرد؛ آن شکست ابزارسازی محفوظ است و با
نسخهٔ ناسازگار یا موفقیت پنهان‌شده اشتباه نمی‌شود.

پس از این شواهد اولیه، فقط override نسخه‌دار
`@prisma/config@6.19.3>effect: 3.22.1` به کاندیدا اضافه شد. این یک
جایگزینی صریح پین upstream است، نه ادعای مجازبودن آن در بازهٔ upstream.
هیچ dependency مستقیم، major upgrade یا blanket override افزوده نشد.
Lockfile یک metadata هشدار deprecation از Registry نیز تازه کرد؛ نسخهٔ
آن بسته تغییر نکرد. نصب frozen موفق و `pnpm why` نسخه3.22.1 را تأیید کرد.

`pnpm audit --prod --audit-level=high` با Exit0، High0 وCritical0 تمام شد.
JSON inventory هنوز به‌علت هفت Moderate موجود Exit1 دارد؛ هر دو نتیجهٔ
خام حفظ شدند و هیچ Advisory نادیده گرفته نشد. هر هفت مورد Nodemailer
10.0.9 هستند و در گزارش نهایی جداگانه فهرست می‌شوند؛ رفع‌شده اعلام نشده‌اند.

آزمون متمرکز مالی/قفل/نشست/Editorial پس از نصب62/0/0 شد. اعتبارسنجی
نهایی Full Vitest، Build، CLI/DB تازه، Audit و مرورگر روی کامیت کاندیدا
در شواهد بیرون مخزن/Issue41 ثبت می‌شود. موفقیت Probe ادعای سازگاری همهٔ
ورودی‌های ممکن یا پذیرش Production نیست. هر به‌روزرسانی آیندهٔ Prisma
باید این override نسخه‌دار را دوباره بررسی و در صورت پین امن upstream
حذف کند. بازگشت کد شامل package وlock قبلی است؛ Schema یا داده تغییری ندارد.
