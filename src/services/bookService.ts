// a data sourcing service. the logic transfer. this file's job is only to 
// * fetch data from Google's server. Its just search and retrieve = External
//* u refer to firebaseService or firestore, that is where u crud


// src/services/googleBooksService.ts
// src/services/googleBooksService.ts
import { GOOGLE_BOOKS_API_KEY } from '@env';

const BASE_URL = 'https://www.googleapis.com/books/v1/volumes';

const GENRE_QUERY_MAP: {[key: string]: string} = {
  'Contemporary': 'contemporary fiction',
  'Memoir': 'memoir books',
  'Dystopian': 'dystopian fiction',
  'Self-Help': 'self help books',
  'Paranormal': 'paranormal romance',
  'Classics': 'classic literature',
  'Graphic Novel': 'graphic novels',
  'Thriller & Suspense': 'thriller suspense',
  'Fantasy': 'fantasy fiction',
  'Mystery': 'mystery fiction',
  'Historical Fiction': 'historical fiction',
};

/** One Google Books query. Throws when it fails, so screens can tell that from "no results". */
const fetchVolumes = async (query: string, maxResults: number): Promise<any[]> => {
  const response = await fetch(
    `${BASE_URL}?q=${encodeURIComponent(query)}&maxResults=${maxResults}&key=${GOOGLE_BOOKS_API_KEY}`
  );
  if (!response.ok) throw new Error(`Google Books responded ${response.status}`);
  const data = await response.json();
  return data.items ?? [];
};

export const fetchBooksByGenre = async (genre: string, maxResults = 10) => {
  const items = await fetchVolumes(GENRE_QUERY_MAP[genre] || genre, maxResults);

  // WE KEEP THE RAW STRUCTURE BUT FIX THE IMAGE SECURITY
  return items.map((item: any) => {
    // 1. We keep volumeInfo so your HomeScreen doesn't "vanish"
    const volumeInfo = item.volumeInfo || {};
    
    // 2. We specifically target the thumbnail inside the object
    if (volumeInfo.imageLinks && volumeInfo.imageLinks.thumbnail) {
      // THE APK FIX: Convert http to https
      volumeInfo.imageLinks.thumbnail = volumeInfo.imageLinks.thumbnail.replace('http://', 'https://');
    }

    // Return the item exactly as the Home Screen expects it
    return item;
  });
};



export const searchBooks = async (query: string, maxResults = 20) => {
  if (!query.trim()) return [];

  const items = await fetchVolumes(query, maxResults);

  // This strips out volumeInfo and returns a clean, flat list of properties
  return items.map((item: any) => {
    const volumeInfo = item.volumeInfo || {};
    const identifiers = volumeInfo.industryIdentifiers || [];
    const isbnObj = identifiers.find((id: any) => id.type === 'ISBN_13') || 
                    identifiers.find((id: any) => id.type === 'ISBN_10');

    return {
      id: item.id,
      title: volumeInfo.title || 'Untitled Book',
      authors: volumeInfo.authors || ['Unknown Author'],
      publisher: volumeInfo.publisher || 'Unknown Publisher',
      description: volumeInfo.description || 'No description available.',
      thumbnail: volumeInfo.imageLinks?.thumbnail ? volumeInfo.imageLinks.thumbnail.replace('http://', 'https://') : undefined,
      isbn: isbnObj ? isbnObj.identifier : undefined,
    };
  });
};