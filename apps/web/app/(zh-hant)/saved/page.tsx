import { SavedPage, savedPageMetadata } from '../../_site/saved-page';

// '/saved': the saved tours in Traditional Chinese.

export function generateMetadata({ searchParams }: PageProps<'/saved'>) {
  return savedPageMetadata('zh-Hant', searchParams);
}

export default function Page({ searchParams }: PageProps<'/saved'>) {
  return <SavedPage locale="zh-Hant" searchParams={searchParams} />;
}
