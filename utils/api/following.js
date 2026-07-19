import {
  DEFAULT_FEATURES,
  FIELD_TOGGLES,
  PAGE_DELAY_MIN_MS,
  PAGE_DELAY_MAX_MS,
  EXTENDED_BREAK_EVERY_PAGES,
  EXTENDED_BREAK_MIN_MS,
  EXTENDED_BREAK_MAX_MS
} from './constants.js';
import { ErrorTypes, XApiError } from './errors.js';
import { getQueryIds } from './query-ids.js';
import { apiRequest, delayWithJitter } from './http.js';

export async function fetchFollowingPage(userId, cursor, csrfToken, signal) {
  const variables = {
    userId,
    count: 20,
    includePromotedContent: false
  };

  if (cursor) {
    variables.cursor = cursor;
  }

  const params = new URLSearchParams({
    variables: JSON.stringify(variables),
    features: JSON.stringify(DEFAULT_FEATURES),
    fieldToggles: JSON.stringify(FIELD_TOGGLES)
  });

  const queryIds = await getQueryIds();
  const queryId = queryIds.Following;
  const url = `https://x.com/i/api/graphql/${queryId}/Following?${params}`;

  return await apiRequest(url, csrfToken, signal);
}

export function parseFollowingResponse(response) {
  const instructions = response?.data?.user?.result?.timeline?.timeline?.instructions || [];
  const addEntriesInstruction = instructions.find((i) =>
    i.type === 'TimelineAddEntries' || i.entries
  );

  if (!addEntriesInstruction) {
    return { users: [], nextCursor: null };
  }

  const entries = addEntriesInstruction.entries || [];
  const users = [];
  let nextCursor = null;

  for (const entry of entries) {
    const itemContent = entry.content?.itemContent;
    if (itemContent?.itemType === 'TimelineUser' || itemContent?.user_results) {
      const userResult = itemContent.user_results?.result;
      if (userResult && userResult.legacy) {
        users.push({
          id: userResult.rest_id,
          screenName: userResult.legacy.screen_name,
          name: userResult.legacy.name,
          profileImage: userResult.legacy.profile_image_url_https?.replace('_normal', '_bigger'),
          description: userResult.legacy.description || '',
          followedBy: userResult.legacy.followed_by || false,
          verified: userResult.is_blue_verified || userResult.legacy.verified || false
        });
      }
    }

    if (entry.content?.entryType === 'TimelineTimelineCursor' ||
        entry.content?.cursorType) {
      if (entry.content.cursorType === 'Bottom' ||
          entry.entryId?.includes('cursor-bottom')) {
        nextCursor = entry.content.value;
      }
    }
  }

  return { users, nextCursor };
}

export async function fetchAllFollowing(
  userId,
  csrfToken,
  onProgress,
  signal,
  startCursor = null,
  options = {}
) {
  const allUsers = [];
  let cursor = startCursor;
  let page = 0;
  const seenUserIds = new Set();
  const seenCursors = new Set(Array.isArray(options.seenCursors) ? options.seenCursors : []);
  const maxUsers = Number.isFinite(options.maxUsers) ? options.maxUsers : Number.POSITIVE_INFINITY;
  const maxPages = Number.isFinite(options.maxPages) ? options.maxPages : Number.POSITIVE_INFINITY;
  const maxDurationMs = Number.isFinite(options.maxDurationMs) ? options.maxDurationMs : Number.POSITIVE_INFINITY;
  const startedAt = Date.now();
  let hitLimit = false;
  let nextCursorForContinue = null;

  while (true) {
    if (signal?.aborted) {
      throw new XApiError(ErrorTypes.API_ERROR, 'Check cancelled');
    }

    if (cursor && seenCursors.has(cursor)) {
      throw new XApiError(
        ErrorTypes.PARSING_ERROR,
        'Repeated pagination cursor detected while fetching following list.'
      );
    }

    if (cursor) {
      seenCursors.add(cursor);
    }

    const response = await fetchFollowingPage(userId, cursor, csrfToken, signal);
    const { users, nextCursor } = parseFollowingResponse(response);
    nextCursorForContinue = nextCursor || null;
    const nextUsers = users.filter((user) => {
      if (!user?.id || seenUserIds.has(user.id)) {
        return false;
      }
      seenUserIds.add(user.id);
      return true;
    });

    allUsers.push(...nextUsers);
    page++;

    if (allUsers.length >= maxUsers || page >= maxPages || (Date.now() - startedAt) >= maxDurationMs) {
      hitLimit = true;
    }

    if (onProgress) {
      onProgress({
        loaded: allUsers.length,
        page
      });
    }

    if (!nextCursor || users.length === 0 || hitLimit) {
      break;
    }

    cursor = nextCursor;

    if (page % EXTENDED_BREAK_EVERY_PAGES === 0) {
      await delayWithJitter(EXTENDED_BREAK_MIN_MS, EXTENDED_BREAK_MAX_MS);
    } else {
      await delayWithJitter(PAGE_DELAY_MIN_MS, PAGE_DELAY_MAX_MS);
    }
  }

  return {
    users: allUsers,
    pageCount: page,
    nextCursor: hitLimit ? nextCursorForContinue : null,
    hasMore: hitLimit && Boolean(nextCursorForContinue),
    hitLimit,
    repeatedCursor: false,
    seenCursors: Array.from(seenCursors)
  };
}
