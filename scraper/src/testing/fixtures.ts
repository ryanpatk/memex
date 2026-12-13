/**
 * Tests only. Invented posts in the shapes the three sources answer with
 * (field names checked against docs.fxembed.com/api, X's embed data as
 * react-tweet reads it, and publish.twitter.com/oembed). The people and the
 * words are made up. The engagement numbers are there on purpose: the tests
 * prove they never leave the scraper.
 */
export const POST_ID = '1860000000000000001';
export const POST_URL = `https://x.com/lee_sample/status/${POST_ID}`;
export const AVATAR = 'https://pbs.twimg.com/profile_images/1000000000000000001/lee_sample_normal.jpg';
export const AVATAR_BIG = 'https://pbs.twimg.com/profile_images/1000000000000000001/lee_sample_400x400.jpg';
export const PHOTO_1 = 'https://pbs.twimg.com/media/InventedPhoto01.jpg';
export const PHOTO_2 = 'https://pbs.twimg.com/media/InventedPhoto02.jpg';
export const VIDEO_THUMB = 'https://pbs.twimg.com/ext_tw_video_thumb/1860000000000000009/pu/img/invented.jpg';

export const LONG_TEXT = `Limewash wants three thin coats, never one thick one.\n\n${'Mist the wall first and keep a wet edge. '.repeat(20).trim()}`;

export const fxtwitterAnswer = (over: Record<string, unknown> = {}) => ({
  code: 200,
  message: 'OK',
  tweet: {
    url: POST_URL,
    id: POST_ID,
    text: LONG_TEXT,
    author: {
      id: '1000000000000000001',
      name: 'Lee Sample',
      screen_name: 'lee_sample',
      avatar_url: AVATAR.replace('_normal', '_200x200'),
      banner_url: 'https://pbs.twimg.com/profile_banners/1000000000000000001/1',
      followers: 4321,
      following: 12,
      likes: 999,
    },
    replies: 3,
    retweets: 14,
    likes: 159,
    bookmarks: 27,
    quotes: 2,
    views: 26535,
    created_at: 'Fri Nov 22 16:00:00 +0000 2024',
    created_timestamp: 1732291200,
    lang: 'en',
    is_note_tweet: true,
    replying_to: 'lee_sample',
    replying_to_status: '1860000000000000000',
    media: {
      all: [
        { type: 'photo', url: PHOTO_1, width: 1200, height: 800 },
        { type: 'photo', url: PHOTO_2, width: 1200, height: 800 },
        { type: 'video', url: 'https://video.twimg.com/ext_tw_video/1860000000000000009/pu/vid/720x720/invented.mp4', thumbnail_url: VIDEO_THUMB, duration: 11 },
      ],
      photos: [{ type: 'photo', url: PHOTO_1 }, { type: 'photo', url: PHOTO_2 }],
    },
    quote: {
      url: 'https://x.com/dana_example/status/1850000000000000009',
      id: '1850000000000000009',
      text: `Every option you add is a decision you handed to someone who came to get something done. ${'More. '.repeat(80)}`,
      author: { name: 'Dana Example', screen_name: 'dana_example', avatar_url: 'https://pbs.twimg.com/profile_images/1000000000000000002/dana_normal.jpg', followers: 10 },
      likes: 5,
      retweets: 1,
    },
    ...over,
  },
});

const RAW = 'Tools &amp; trowels: three thin coats &gt; one thick. Notes https://t.co/abcdefghij https://t.co/zyxwvutsrq';

export const syndicationAnswer = (over: Record<string, unknown> = {}) => ({
  __typename: 'Tweet',
  id_str: POST_ID,
  lang: 'en',
  favorite_count: 159,
  conversation_count: 3,
  created_at: '2024-11-22T16:00:00.000Z',
  display_text_range: [0, 83],
  text: RAW,
  entities: {
    urls: [{ url: 'https://t.co/abcdefghij', expanded_url: 'https://example.org/limewash-notes', display_url: 'example.org/limewash-notes', indices: [60, 83] }],
    media: [{ url: 'https://t.co/zyxwvutsrq', expanded_url: `${POST_URL}/photo/1`, display_url: 'pic.x.com/zyxwvutsrq', indices: [84, 107] }],
  },
  user: { id_str: '1000000000000000001', name: 'Lee Sample', screen_name: 'lee_sample', profile_image_url_https: AVATAR, verified: false },
  mediaDetails: [{ type: 'photo', media_url_https: PHOTO_1, url: 'https://t.co/zyxwvutsrq', indices: [84, 107] }],
  photos: [{ url: PHOTO_1, width: 1200, height: 800 }],
  quoted_tweet: {
    id_str: '1850000000000000009',
    text: 'Every option you add is a decision you handed to someone else.',
    favorite_count: 5,
    user: { name: 'Dana Example', screen_name: 'dana_example', profile_image_url_https: 'https://pbs.twimg.com/profile_images/1000000000000000002/dana_normal.jpg' },
    entities: {},
  },
  ...over,
});

export const oembedAnswer = (html?: string) => ({
  url: POST_URL,
  author_name: 'Lee Sample',
  author_url: 'https://x.com/lee_sample',
  html:
    html ??
    '<blockquote class="twitter-tweet" data-dnt="true"><p lang="en" dir="ltr">Limewash wants three thin coats &amp; a wet edge.<br><br>Don&#39;t rush it, <a href="https://x.com/dana_example?ref_src=twsrc%5Etfw">@dana_example</a> <a href="https://x.com/hashtag/lime?src=hash&amp;ref_src=twsrc%5Etfw">#lime</a> <a href="https://t.co/zyxwvutsrq">pic.twitter.com/zyxwvutsrq</a></p>&mdash; Lee Sample (@lee_sample) <a href="https://x.com/lee_sample/status/1860000000000000001?ref_src=twsrc%5Etfw">November 22, 2024</a></blockquote>\n',
  width: 550,
  type: 'rich',
  provider_name: 'X',
  version: '1.0',
});

export const xPageHtml = (image = AVATAR) => `<!doctype html><html><head>
<title>Lee Sample on X: "Limewash wants three thin coats." / X</title>
<meta property="og:title" content="Lee Sample (@lee_sample) on X">
<meta property="og:description" content="“Limewash wants three thin coats, never one thick one. Don&#39;t rush it.”">
<meta property="og:image" content="${image}">
</head><body><div id="react-root"></div></body></html>`;
