import { SavedPage, savedPageMetadata } from '../../_site/saved-page';

// '/zh-hans/saved': the saved tours in Simplified Chinese.

export function generateMetadata({ searchParams }: PageProps<'/saved'>) {
  return savedPageMetadata('zh-Hans', searchParams);
}

export default function Page({ searchParams }: PageProps<'/zh-hans/saved'>) {
  return <SavedPage locale="zh-Hans" searchParams={searchParams} />;
}
