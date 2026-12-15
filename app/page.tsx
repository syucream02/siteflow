import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'SiteFlow | 案件の進捗を、会議と次の行動につなぐ。',
  description: '担当者や進捗状況を共有し、前回の会議からの変化を確認。決定事項や未対応の業務を、次の行動につなげる業務管理ツール。',
};

type ScreenProps = {
  name: string;
  alt: string;
  desktop: readonly [width: number, height: number];
  mobile: readonly [width: number, height: number];
  caption: string;
  eager?: boolean;
};

function Screen({ name, alt, desktop, mobile, caption, eager }: ScreenProps) {
  return (
    <figure className={styles.screen}>
      <picture>
        <source media="(max-width: 600px)" srcSet={`/siteflow/${name}-mobile.webp`} width={mobile[0]} height={mobile[1]} />
        <Image
          src={`/siteflow/${name}.webp`}
          alt={alt}
          width={desktop[0]}
          height={desktop[1]}
          unoptimized
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : undefined}
        />
      </picture>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

export default function Home() {
  return (
    <div className={styles.page}>
      <a className={styles.skipLink} href="#main">本文へ移動</a>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerInner}`}>
          <Link className={styles.brand} href="/">SiteFlow<span aria-hidden="true">.</span></Link>
          <nav aria-label="メインナビゲーション" className={styles.nav}>
            <a href="#features">機能</a>
            <Link href="/demo">公開デモ</Link>
            <Link href="/workspace">ログイン</Link>
          </nav>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <section className={`${styles.container} ${styles.hero}`} aria-labelledby="hero-title">
          <h1 id="hero-title">案件の進捗を、<br className={styles.heroBreak} />会議と次の行動につなぐ。</h1>
          <p className={styles.lead}>担当者や進捗状況を共有し、前回の会議からの変化を確認。決定事項や未対応の業務を、次の行動につなげる業務管理ツール。</p>
          <div className={styles.actions}>
            <Link className={styles.primary} href="/demo">公開デモを試す</Link>
            <a className={styles.secondary} href="#features">機能を見る <span aria-hidden="true">↓</span></a>
          </div>
          <p className={styles.hint}>登録不要の公開デモで、案件管理から進捗会議、会議記録、引き継ぎまでの流れを体験できます。</p>

          <div className={styles.heroProduct}>
            <p className={styles.productHeader}>進捗会議</p>
            <Screen name="lp-meeting" desktop={[1948, 878]} mobile={[764, 956]} eager
              alt="歩道補修の現地確認。前回40％、今回60％、20ポイント増加。「確認済みにして次へ」ボタンがある。"
              caption="認証付きワークスペースの会議画面 · 架空データ" />
          </div>
        </section>

        <section id="features" className={styles.problem} aria-labelledby="problem-title">
          <div className={`${styles.container} ${styles.split}`}>
            <h2 id="problem-title">会議前の情報集めを、<br />ひとつの場所で。</h2>
            <p>案件の進捗、前回確認した内容、残っている対応が別々の場所にあると、話し合う前に状況をそろえる時間がかかります。SiteFlowでは、案件を起点に会議の記録と次の対応をたどれます。</p>
          </div>
        </section>

        <section className={`${styles.container} ${styles.feature} ${styles.split}`} aria-labelledby="projects-title">
          <div className={styles.featureCopy}>
            <h2 id="projects-title">確認したい案件を、<br />条件で絞る。</h2>
            <p>複数の案件が並行しているときは、案件名・番号、担当者、状態、進捗率で検索。たとえば「歩道補修の現地確認」を開く前に、一覧で主担当・納期・進捗を確認できます。</p>
          </div>
          <Screen name="lp-projects" desktop={[1692, 1078]} mobile={[764, 1316]}
            alt="「歩道」で絞り込んだ案件一覧。歩道補修の現地確認など3件の主担当、納期、状態、進捗率が並ぶ。"
            caption="絞り込んだ案件の担当・納期・進捗を一覧で確認。" />
        </section>

        <section className={styles.meeting} aria-labelledby="meeting-title">
          <div className={styles.container}>
            <div className={`${styles.split} ${styles.sectionIntro}`}>
              <h2 id="meeting-title">前回からの変化と、<br />決まったことを残す。</h2>
              <p>会議では前回の有効な確認記録と進捗・状態を比較できます。歩道補修の現地確認では40％から60％に進んだことを確認し、相談の内容と決定事項を案件ごとに保存します。</p>
            </div>
            <Screen name="lp-records" desktop={[1948, 538]} mobile={[764, 912]}
              alt="保存済みの会議記録。歩道の段差と工事中の歩行者動線を相談し、駅側の2区間を優先すると決定した。"
              caption="相談内容と決定事項を案件ごとに記録。" />
          </div>
        </section>

        <section className={`${styles.container} ${styles.feature} ${styles.handoff}`} aria-labelledby="handoff-title">
          <div className={`${styles.split} ${styles.sectionIntro}`}>
            <h2 id="handoff-title">残った対応を選び、<br />次の会議へ。</h2>
            <p>「寸法表を提出」のような対応事項に担当者を付け、必要なら期限も記録。前の会議が終了した後も未対応なら、次の会議で選んで引き継げます。引き継いだ後は元の会議をたどれます。</p>
          </div>
          <div className={styles.sequence}>
            <Screen name="lp-carry" desktop={[1324, 406]} mobile={[764, 532]}
              alt="前の会議からの引き継ぎ候補。「補修候補区間の寸法表を提出する」を選択できる。"
              caption="前の会議に残った対応を選択。" />
            <Screen name="lp-action" desktop={[1324, 442]} mobile={[764, 520]}
              alt="引き継いだ寸法表の提出は未対応。担当者と期限、「引き継ぎ元の会議を見る」ボタンが表示される。"
              caption="今回の会議から、引き継ぎ元と担当を確認。" />
          </div>
        </section>

        <section className={`${styles.container} ${styles.feature} ${styles.split} ${styles.team}`} aria-labelledby="team-title">
          <div className={styles.featureCopy}>
            <h2 id="team-title">役割に応じて、<br />メンバーを管理する。</h2>
            <p>同じ案件を扱うチームでも、メンバーと管理者ではできる操作が異なります。管理者は役割を変更し、既存の認証済みアカウントをチームに招待できます。</p>
          </div>
          <Screen name="lp-team" desktop={[1580, 560]} mobile={[764, 834]}
            alt="チーム設定のメンバー一覧。自分が管理者で、ほかの2人は一般メンバーと分かる。"
            caption="チーム設定ではメンバーと役割を確認できます。" />
        </section>

        <section className={`${styles.container} ${styles.background} ${styles.split}`} aria-labelledby="background-title">
          <h2 id="background-title">開発の背景</h2>
          <p>土木建設コンサルタントの業務経験から、案件の進捗、会議で確認したこと、その後の対応をたどりやすくしたいと考え、ポートフォリオとして開発しています。</p>
        </section>

        <section id="demo" className={styles.demo} aria-labelledby="demo-title">
          <div className={styles.container}>
            <h2 id="demo-title">SiteFlowを体験する</h2>
            <div className={styles.demoOptions}>
              <div>
                <h3>公開デモ</h3>
                <p>架空の案件で、検索や進捗更新、前回会議との比較、会議記録の保存、対応事項の引き継ぎを試せます。変更はブラウザー内だけに反映され、再読み込みで初期状態に戻ります。</p>
                <Link className={styles.primary} href="/demo">公開デモを試す</Link>
              </div>
              <div>
                <h3>認証付きワークスペース</h3>
                <p>ログインして、チームの案件や会議記録を継続的に管理できます。メンバーとの情報共有、権限管理、個人アカウント設定にも対応しています。</p>
                <Link className={styles.secondary} href="/workspace">既存アカウントでログイン</Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className={`${styles.container} ${styles.footer}`}>
        <Link className={styles.brand} href="/">SiteFlow<span aria-hidden="true">.</span></Link>
        <p>架空データを使った学習用ポートフォリオ</p>
      </footer>
    </div>
  );
}
