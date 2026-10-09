import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Shell } from "@/components/Shell";
import { getCopy } from "@/lib/copy";
import { isLocale } from "@/lib/config";
import { pageMetadata } from "@/lib/seo";
import { text, type Dict } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : "en";
  const ui = getCopy(locale).ui as Dict;
  return pageMetadata({
    locale,
    path: "/privacy",
    title: text(ui.legal_h),
    description: text(ui.legal_p),
    index: false,
  });
}

export default async function Privacy({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = getCopy(locale);
  const ui = copy.ui as Dict;
  return (
    <Shell locale={locale} copy={copy} suffix="/privacy" legal>
      <main id="content" className="wrap">
        <h1>{text(ui.legal_h)}</h1>
        <p className="stub">{text(ui.legal_p)}</p>
        {locale === "ar" ? (
          <p className="stub">
            نستخدم <bdi dir="ltr">Umami</bdi> لفهم طريقة استخدام هذا الموقع. نستضيف <bdi dir="ltr">Umami</bdi> بأنفسنا، وهو لا يستخدم
            ملفات تعريف الارتباط ولا يجمع بيانات شخصية. الغرض تحسين الموقع، والأساس القانوني هو المصلحة المشروعة. لا يعمل{" "}
            <bdi dir="ltr">Google Analytics</bdi> إلا بعد موافقتكم، ويستخدم ملفات تعريف الارتباط. يمكنكم تغيير هذا الاختيار بمسح
            الإعداد المحفوظ في المتصفح، أو عبر رابط «إعدادات ملفات تعريف الارتباط» في أسفل الصفحة.
          </p>
        ) : (
          <p className="stub">
            We use Umami to understand how this site is used. Umami is self-hosted, does not use cookies, and does not collect
            personal data. The purpose is to improve the site, and the legal basis is legitimate interest. Google Analytics runs
            only after you accept. It uses cookies. You can change that choice by clearing the saved setting in your browser, or
            with the Cookie settings link in the footer.
          </p>
        )}
      </main>
    </Shell>
  );
}
