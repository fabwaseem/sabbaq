import { Reveal } from "./Reveal";
import { LiteYouTube } from "./LiteYouTube";
import { Rich, plain } from "./Rich";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export function Demo({ locale, copy, videoId }: { locale: Locale; copy: Dict; videoId: string | null }) {
  const s3 = copy.s3 as Dict;
  const ui = copy.ui as Dict;
  return (
    <section className="sec demo" id="demo">
      <div className="wrap">
        <Reveal className="sec-head row">
          <h2 className="h2">{text(s3.h)}</h2>
          <p className="lede">
            <Rich html={text(s3.lede)} />
          </p>
        </Reveal>
        <div className="tray">
          <LiteYouTube
            locale={locale}
            videoId={videoId}
            title={plain(text(s3.play_aria || s3.cap))}
            caption={text(s3.cap)}
            capsub={text(s3.capsub)}
            duration={text(s3.dur)}
            alt={text(s3.alt)}
            placeholder={text(s3.ph)}
            playLabel={text(s3.play_aria || ui.skip)}
          />
        </div>
      </div>
    </section>
  );
}
