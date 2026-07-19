import { FIELD_TOGGLES } from './constants.js';
import { ErrorTypes, XApiError } from './errors.js';
import { getQueryIds } from './query-ids.js';
import { apiRequest } from './http.js';

export async function getUserByScreenName(screenName, csrfToken, signal) {
  const variables = {
    screen_name: screenName,
    withSafetyModeUserFields: true
  };

  const features = {
    hidden_profile_subscriptions_enabled: true,
    rweb_tipjar_consumption_enabled: true,
    responsive_web_graphql_exclude_directive_enabled: true,
    verified_phone_label_enabled: false,
    subscriptions_verification_info_is_identity_verified_enabled: true,
    subscriptions_verification_info_verified_since_enabled: true,
    highlights_tweets_tab_ui_enabled: true,
    responsive_web_twitter_article_notes_tab_enabled: true,
    subscriptions_feature_can_gift_premium: true,
    creator_subscriptions_tweet_preview_api_enabled: true,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    responsive_web_graphql_timeline_navigation_enabled: true
  };

  const params = new URLSearchParams({
    variables: JSON.stringify(variables),
    features: JSON.stringify(features),
    fieldToggles: JSON.stringify(FIELD_TOGGLES)
  });

  const queryIds = await getQueryIds();
  const queryId = queryIds.UserByScreenName;
  const url = `https://x.com/i/api/graphql/${queryId}/UserByScreenName?${params}`;

  const data = await apiRequest(url, csrfToken, signal);
  let userResult = data?.data?.user?.result;

  if (userResult?.__typename === 'UserUnavailable') {
    throw new XApiError(ErrorTypes.API_ERROR, 'User not found or unavailable');
  }

  if (!userResult || !userResult.rest_id) {
    throw new XApiError(ErrorTypes.API_ERROR, 'Failed to get user info. Please check the username.');
  }

  return {
    id: userResult.rest_id,
    screenName: userResult.legacy?.screen_name || screenName,
    name: userResult.legacy?.name || screenName,
    profileImage: userResult.legacy?.profile_image_url_https?.replace('_normal', '_200x200'),
    followingCount: userResult.legacy?.friends_count || 0,
    followersCount: userResult.legacy?.followers_count || 0
  };
}

export async function getCurrentUser(csrfToken, signal) {
  const variables = {
    withCommunitiesMemberships: false,
    withSubscribedTab: false,
    withCommunitiesCreation: false
  };

  const features = {
    responsive_web_graphql_exclude_directive_enabled: true,
    verified_phone_label_enabled: false,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    responsive_web_graphql_timeline_navigation_enabled: true
  };

  const params = new URLSearchParams({
    variables: JSON.stringify(variables),
    features: JSON.stringify(features)
  });

  const queryIds = await getQueryIds();
  const queryId = queryIds.Viewer;
  const url = `https://x.com/i/api/graphql/${queryId}/Viewer?${params}`;

  const data = await apiRequest(url, csrfToken, signal);
  const viewer = data?.data?.viewer?.user_results?.result;

  if (!viewer || !viewer.legacy) {
    throw new XApiError(ErrorTypes.NOT_AUTHENTICATED, 'Could not detect logged-in user. Please log in to X.com first.');
  }

  return {
    id: viewer.rest_id,
    screenName: viewer.legacy.screen_name,
    name: viewer.legacy.name,
    profileImage: viewer.legacy.profile_image_url_https?.replace('_normal', '_200x200'),
    verified: viewer.is_blue_verified || viewer.legacy.verified || false,
    followingCount: viewer.legacy?.friends_count || 0,
    followersCount: viewer.legacy?.followers_count || 0
  };
}
