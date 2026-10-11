import { Reveal } from "../content/Reveal";
import { Container, Section, SectionHeader } from "../ui/primitives";
import { LiteYouTube } from "../content/LiteYouTube";
import { Rich, plain } from "../content/Rich";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export function Demo({ locale, copy, videoId }: { locale: Locale; copy: Dict; videoId: string | null }) {
  const s3 = copy.s3 as Dict;
  const ui = copy.ui as Dict;
  return (
    <Section className="demo" id="demo">
      <Container>
        <Reveal>
          <SectionHeader align="start" layout="row" title={text(s3.h)} lede={<Rich html={text(s3.lede)} />} />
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
      </Container>
    </Section>
  );
}
