export interface ImageSearchProvider {
  id: 'brave';
  search(apiKey: string, query: string): Promise<string[] /* image URLs */>;
}
