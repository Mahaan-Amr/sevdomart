# دفتر وابستگی‌های خط پایه

## رفع خطای ممیزی آماده‌سازی گروهی

برای سبز شدن ممیزی [شروع آماده‌سازی چند سفارش](https://github.com/Mahaan-Amr/sevomart/pull/373)،
Next.js به `16.4.5` (MIT) و بسته‌های OpenTelemetry Node به مجموعهٔ سازگار
`0.80.0`، `0.222.0` و `2.11.0` (Apache-2.0) ارتقا می‌یابند. نسخه‌های غیرمستقیم
`glob` و `minimatch` (BlueOak-1.0.0) و `effect`، `cross-spawn` و
`fast-xml-parser` (MIT) نیز در همان زنجیره‌های موجود به نسخه‌های اصلاح‌شده
می‌روند. دلیل تغییر، یافته‌های ممیزی در لایهٔ وب، تله‌متری، ابزار Prisma و
خواندن دادهٔ XML است. نسخه‌ها از رجیستری نگهدارندگان و به‌صورت دقیق ثبت می‌شوند.
عمق تغییر را ممیزی تولید، آزمون‌های مخزن و ساخت runtime بررسی می‌کنند.

## رفع آسیب‌پذیری‌های مانع CI

در [رفع آسیب‌پذیری وابستگی‌های مانع CI](https://github.com/Mahaan-Amr/sevomart/issues/283)،
نسخه‌های Next.js، NestJS، Fastify، Zod و Sharp و وابستگی‌های غیرمستقیم آسیب‌پذیر به
نسخه‌های اصلاح‌شده ارتقا می‌یابند. overrideهای glob و minimatch به نسخه‌های جدیدتر با
مجوز BlueOak-1.0.0 می‌روند؛ metadata رجیستری پشتیبانی Node 22 را اعلام می‌کند. اثر این
تغییر بر مصرف‌کنندگان و سازگاری عملی باید با آزمون قرارداد، ساخت، integration و هر دو
مسیر native و Docker بررسی شود. بستهٔ runtime تازه‌ای به‌عنوان قابلیت محصول افزوده نمی‌شود.
Zod `4.6.6` اصلاح امنیتی محدودیت مصرف حافظه را دارد، اما به‌صورت پیش‌فرض ثانیه را در
تاریخ‌زمان دارای منطقهٔ زمانی اجباری می‌کند. patch محلی فقط تولید الگوی تاریخ‌زمان را
برای حفظ قرارداد منتشرشدهٔ سوو به رفتار قبلی برمی‌گرداند؛ مسیر اصلاح امنیتی آرایه را
تغییر نمی‌دهد. آزمون سازگاری و هش کامل OpenAPI این رفتار را پایش می‌کنند. این patch
باید در هر ارتقای بعدی Zod دوباره مرور شود.

## اسکن دسترس‌پذیری نسخه نمایشی

در [ثبت baselineهای بصری و evidence pack نسخه نمایشی](https://github.com/Mahaan-Amr/sevomart/issues/166)،
`@axe-core/playwright` نسخه دقیق `4.13.0` با مجوز `MPL-2.0` به وابستگی‌های توسعه اضافه می‌شود.
نگهدارنده Deque و مخزن رسمی `dequelabs/axe-core-npm` است؛ نسخه و مجوز در ۲۰۲۶-۰۹-۰۳ از registry بررسی شد.
این ابزار برای الزام اسکن serious/critical تصمیم پذیرش لازم است؛ سنجش هندسه و کنتراست موجود جای اسکن قواعد دسترس‌پذیری را نمی‌گیرد.
اسکن فقط در مرورگر آزمون محلی اجرا می‌شود و سرویس خارجی یا dependency runtime محصول اضافه نمی‌کند.
گزارش تحویلی فقط شناسه قاعده، شدت و تعداد موارد را نگه می‌دارد؛ HTML، متن، selector و URL نتیجهٔ خام به artifact راه نمی‌یابند.
نسخه دقیق، lockfile و سیاست supply-chain موجود برقرارند. مرور دستی صفحه‌کلید، متن فارسی و baseline همچنان مستقل و اجباری است.

این ثبت در تاریخ ۱۴۰۵-۰۵-۲۴ برای Issue
[آماده‌سازی خط پایه توسعه، تست و CI](https://github.com/Mahaan-Amr/sevomart/issues/18)
انجام شده است. همهٔ نسخه‌ها دقیق و lockfile تحت کنترل supply-chain policy است؛
`pnpm audit --prod` در خط تحویل اجرا می‌شود و advisory با شدت بالا پیش از ادغام رفع می‌شود.

| گروه                                              | دلیل ورود                                                  | نگهداری و مجوز                                          | اثر امنیتی و کنترل                                                                                                                                        |
| ------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js، React و typeهای React                    | PWA واکنش‌گرا طبق ADR-001                                  | پروژه‌های فعال؛ MIT                                     | سطح HTTP مرورگر؛ نسخه دقیق، CSP و patch هفتگی در ادامه                                                                                                    |
| NestJS، Fastify، Swagger، RxJS و reflect-metadata | API modular monolith و OpenAPI طبق ADR-001                 | پروژه‌های فعال؛ MIT یا Apache-2.0                       | ورودی شبکه؛ validation، نسخه دقیق و audit الزامی                                                                                                          |
| Zod                                               | قرارداد runtime مشترک و محیط type-safe                     | فعال؛ MIT                                               | پردازش دادهٔ ورودی؛ schemaهای محدود و نسخه دقیق                                                                                                           |
| Prisma                                            | schema و migration قابل‌مرور PostgreSQL                    | فعال؛ Apache-2.0                                        | دسترسی داده و code generation؛ SQL review، مالکیت جدول/migration و نسخه دقیق                                                                              |
| OpenTelemetry Node                                | trace قابل‌انتقال بدون قفل‌شدن به provider                 | فعال؛ Apache-2.0                                        | exporter فقط با endpoint صریح فعال و payload حساس ممنوع                                                                                                   |
| TypeScript، ESLint، Prettier و type packages      | strict typecheck و کنترل قالب/قواعد CI                     | فعال؛ MIT یا Apache-2.0                                 | فقط build-time؛ lockfile و اجرای CI روی PR                                                                                                                |
| Vitest و Playwright                               | unit/contract و E2E                                        | فعال؛ MIT و Apache-2.0                                  | فقط test-time؛ مرورگر ایزوله CI                                                                                                                           |
| Postgres.js                                       | persistence نشست ماژول هویت و integration واقعی PostgreSQL | فعال؛ Unlicense                                         | runtime دسترسی داده؛ query پارامتری، credential محیطی، connection pool محدود و audit وابستگی                                                              |
| Sharp و libvips                                   | تشخیص واقعی و قابل‌خواندن بودن لوگو و جلد پیش از ذخیره     | Sharp فعال؛ Apache-2.0، libvips فعال؛ LGPL-2.1-or-later | پردازش بایت ورودی و binary بومی؛ نسخه دقیق، build مجاز صریح، سقف ۲۴ میلیون پیکسل، توقف روی هشدار decode، تطبیق format با MIME، audit و به‌روزرسانی امنیتی |
| Fastify multipart                                 | دریافت stream محدود فایل بدون سربار Base64                 | فعال؛ MIT                                               | ورودی شبکه؛ سقف ۱۰ MB، یک فایل و یک field، decode کامل و rate limit                                                                                      |
| MinIO SDK و MinIO Server                          | object storage خصوصی اصل و مشتق رسانه                      | فعال؛ Apache-2.0 / AGPL-3.0                             | credential فقط runtime، bucket خصوصی، bind محلی و تحویل فقط از API                                                                                       |
| tsx                                               | اجرای watch در توسعه                                       | فعال؛ MIT                                               | فقط development؛ در image تولید نصب نمی‌شود                                                                                                               |
| `js-yaml` override                                | بستن advisory زنجیره Swagger                               | فعال؛ MIT                                               | نسخه patch‌شده `5.4.1` در کل workspace تحمیل شده است                                                                                                      |

وابستگی‌های `@sevo/*` داخلی و private هستند و مجوز خارجی ندارند. افزودن گروه یا package
جدید باید دلیل، وضعیت نگهداری، مجوز، سطح حمله و کنترل آن را پیش از merge به همین سند بیفزاید.
