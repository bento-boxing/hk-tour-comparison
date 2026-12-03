import { SavedPage, savedPageMetadata } from '../../_site/saved-page';

// '/en/saved': the saved tours in English.

export function generateMetadata({ searchParams }: PageProps<'/saved'>) {
  return savedPageMetadata('en', searchParams);
}

export default function Page({ searchParams }: PageProps<'/en/saved'>) {
  return <SavedPage locale="en" searchParams={searchParams} />;
}
