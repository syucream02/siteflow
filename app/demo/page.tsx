import type { Metadata } from 'next';
import { DemoWorkspace } from '@/components/siteflow/demo-workspace';

export const metadata: Metadata = {
  title: '公開デモ | SiteFlow',
  description: '登録不要の公開デモです。架空の案件で検索、進捗更新、前回会議との比較、会議記録の保存、対応事項の引き継ぎを試せます。再読み込みで初期状態に戻ります。',
};

export default function DemoPage() {
  return <DemoWorkspace />;
}
