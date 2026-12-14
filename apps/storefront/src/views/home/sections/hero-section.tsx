import { Container } from "@components/ui"
import { t } from "@lib/i18n"
import Image from "next/image"
import Link from "next/link"

import styles from "./hero-section.module.css"

const guarantees = [
  {
    label: "home.hero.authenticity",
    icon: (
      <>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
  },
  {
    label: "home.hero.shipping",
    icon: (
      <>
        <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
        <path d="M15 18H9" />
        <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
        <circle cx="17" cy="18" r="2" />
        <circle cx="7" cy="18" r="2" />
      </>
    ),
  },
  {
    label: "home.hero.support",
    icon: (
      <path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3" />
    ),
  },
  {
    label: "home.hero.securePayment",
    icon: (
      <>
        <rect width="20" height="14" x="2" y="5" rx="2" />
        <line x1="2" x2="22" y1="10" y2="10" />
      </>
    ),
  },
] as const

function PawWatermarkShapes() {
  return (
    <>
      <ellipse
        cx="14"
        cy="9"
        rx="3.2"
        ry="4.4"
        transform="rotate(-18 14 9)"
      />
      <ellipse
        cx="22.5"
        cy="5.5"
        rx="3"
        ry="4.4"
        transform="rotate(-6 22.5 5.5)"
      />
      <ellipse
        cx="31.5"
        cy="6.2"
        rx="3"
        ry="4.4"
        transform="rotate(8 31.5 6.2)"
      />
      <ellipse
        cx="39"
        cy="11"
        rx="3.2"
        ry="4.3"
        transform="rotate(22 39 11)"
      />
      <path d="M26.5 15.5C21.2 15.5 16.5 19.8 15.6 25.2C14.9 29.4 17.6 32.5 21.4 32.1C23.5 31.9 24.9 31.2 26.5 31.2C28.1 31.2 29.5 31.9 31.6 32.1C35.4 32.5 38.1 29.4 37.4 25.2C36.5 19.8 31.8 15.5 26.5 15.5Z" />
    </>
  )
}

function DesktopPawWatermarks() {
  return (
    <svg
      className={styles.desktopPaws}
      viewBox="0 0 1280 646"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <g id="hero-desktop-paw">
          <PawWatermarkShapes />
        </g>
      </defs>
      <use
        href="#hero-desktop-paw"
        transform="translate(1158, 56) rotate(-22) scale(1.15)"
        fill="#D48C46"
        fillOpacity="0.18"
      />
      <use
        href="#hero-desktop-paw"
        transform="translate(1062, 122) rotate(-14) scale(0.95)"
        fill="#1B4332"
        fillOpacity="0.13"
      />
      <use
        href="#hero-desktop-paw"
        transform="translate(952, 76) rotate(-28) scale(1.05)"
        fill="#D48C46"
        fillOpacity="0.16"
      />
      <use
        href="#hero-desktop-paw"
        transform="translate(822, 138) rotate(-18) scale(0.9)"
        fill="#1B4332"
        fillOpacity="0.12"
      />
      <use
        href="#hero-desktop-paw"
        transform="translate(710, 72) rotate(-25) scale(0.85)"
        fill="#D48C46"
        fillOpacity="0.14"
      />
      <use
        href="#hero-desktop-paw"
        transform="translate(1148, 488) rotate(16) scale(1.1)"
        fill="#1B4332"
        fillOpacity="0.13"
      />
      <use
        href="#hero-desktop-paw"
        transform="translate(1018, 532) rotate(8) scale(0.94)"
        fill="#D48C46"
        fillOpacity="0.17"
      />
      <use
        href="#hero-desktop-paw"
        transform="translate(882, 486) rotate(22) scale(1.0)"
        fill="#1B4332"
        fillOpacity="0.12"
      />
      <use
        href="#hero-desktop-paw"
        transform="translate(752, 542) rotate(12) scale(0.88)"
        fill="#D48C46"
        fillOpacity="0.15"
      />
      <use
        href="#hero-desktop-paw"
        transform="translate(1188, 286) rotate(-10) scale(0.9)"
        fill="#D48C46"
        fillOpacity="0.14"
      />
    </svg>
  )
}

function MobilePawWatermarks() {
  return (
    <svg
      className={styles.mobilePaws}
      viewBox="0 0 390 320"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <g id="hero-mobile-paw">
          <PawWatermarkShapes />
        </g>
      </defs>
      <use
        href="#hero-mobile-paw"
        transform="translate(318, 12) rotate(-20) scale(0.95)"
        fill="#D48C46"
        fillOpacity="0.16"
      />
      <use
        href="#hero-mobile-paw"
        transform="translate(32, 34) rotate(18) scale(0.85)"
        fill="#1B4332"
        fillOpacity="0.12"
      />
      <use
        href="#hero-mobile-paw"
        transform="translate(326, 246) rotate(12) scale(0.92)"
        fill="#1B4332"
        fillOpacity="0.12"
      />
      <use
        href="#hero-mobile-paw"
        transform="translate(26, 232) rotate(-16) scale(0.88)"
        fill="#D48C46"
        fillOpacity="0.16"
      />
    </svg>
  )
}

function DesktopOrganicBackdrop() {
  return (
    <svg
      className={styles.desktopBackdrop}
      viewBox="0 0 740 644"
      preserveAspectRatio="xMidYMax slice"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M72 644C42 518 48 372 114 252C184 126 318 54 468 64C596 72 686 160 708 292C730 420 674 554 592 644H72Z"
        fill="#EFE2CE"
        fillOpacity="0.72"
      />
      <path
        d="M122 644C96 528 102 394 164 282C226 168 344 106 476 116C586 124 660 202 674 322C688 434 638 558 566 644"
        stroke="#D48C46"
        strokeOpacity="0.28"
        strokeWidth="1.2"
      />
    </svg>
  )
}

function MobileOrganicBackdrop() {
  return (
    <svg
      className={styles.mobileBackdrop}
      viewBox="0 0 390 360"
      preserveAspectRatio="xMidYMid meet"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="195" cy="185" r="168" fill="#EFE2CE" fillOpacity="0.68" />
      <circle
        cx="195"
        cy="185"
        r="154"
        stroke="#D48C46"
        strokeOpacity="0.24"
        strokeWidth="1"
      />
    </svg>
  )
}

function PawCtaGraphic() {
  return (
    <svg
      className={styles.ctaSvg}
      viewBox="0 0 220 164"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <g className={`${styles.pawToe} ${styles.pawToe1}`}>
        <ellipse
          className={styles.pawFill}
          cx="32"
          cy="60"
          rx="16"
          ry="22"
          transform="rotate(-22 32 60)"
          stroke="#D48C46"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
      </g>
      <g className={`${styles.pawToe} ${styles.pawToe2}`}>
        <ellipse
          className={styles.pawFill}
          cx="80"
          cy="30"
          rx="17"
          ry="24"
          transform="rotate(-8 80 30)"
          stroke="#D48C46"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
      </g>
      <g className={`${styles.pawToe} ${styles.pawToe3}`}>
        <ellipse
          className={styles.pawFill}
          cx="140"
          cy="30"
          rx="17"
          ry="24"
          transform="rotate(8 140 30)"
          stroke="#D48C46"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
      </g>
      <g className={`${styles.pawToe} ${styles.pawToe4}`}>
        <ellipse
          className={styles.pawFill}
          cx="188"
          cy="60"
          rx="16"
          ry="22"
          transform="rotate(22 188 60)"
          stroke="#D48C46"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
      </g>
      <path
        className={styles.pawFill}
        d="M110 66C76 66 44 83 31 108C20 129 31 153 56 156C76 158 92 149 110 149C128 149 144 158 164 156C189 153 200 129 189 108C176 83 144 66 110 66Z"
        stroke="#D48C46"
        strokeOpacity="0.55"
        strokeWidth="1.5"
      />
    </svg>
  )
}

export function HeroSection() {
  return (
    <section
      aria-labelledby="home-hero-title"
      dir="rtl"
      className="pb-8 pt-5 small:pb-12"
    >
      <Container className="max-w-[1344px]">
        <div className={styles.banner}>
          <div className={styles.main}>
            <DesktopPawWatermarks />
            <div className={styles.content}>
              <MobilePawWatermarks />
              <h1 id="home-hero-title" className={styles.headline}>
                {t("home.hero.titleStart")}{" "}
                <span className={styles.headlineAccent}>
                  {t("home.hero.titleAccent")}
                </span>{" "}
                {t("home.hero.titleEnd")}
              </h1>
              <Link href="/categories" className={styles.cta}>
                <PawCtaGraphic />
                <span className={styles.ctaLabel}>
                  {t("home.exploreProducts")}
                </span>
              </Link>
            </div>
            <div className={styles.visual}>
              <MobileOrganicBackdrop />
              <DesktopOrganicBackdrop />
              <div className={styles.photo}>
                <Image
                  src="/images/home/dog-cat-hugging.jpeg"
                  alt={t("home.hero.imageAlt")}
                  fill
                  priority
                  fetchPriority="high"
                  sizes="(min-width: 1344px) 650px, (min-width: 1024px) 50vw, (min-width: 560px) 520px, 100vw"
                  className={styles.photoImage}
                />
              </div>
            </div>
          </div>
          <ul
            aria-label={t("home.hero.trustLabel")}
            className={styles.guarantees}
          >
            {guarantees.map(({ label, icon }) => (
              <li key={label} className={styles.guaranteeItem}>
                <span className={styles.guaranteeIcon} aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    focusable="false"
                  >
                    {icon}
                  </svg>
                </span>
                <span className={styles.guaranteeLabel}>{t(label)}</span>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  )
}
