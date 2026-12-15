import * as httpApi from './http/api'
import * as mockApi from './mock/api'
import * as httpBusiness from './http/business'
import * as mockBusiness from './mock/business'
import * as httpSocial from './http/social'
import * as mockSocial from './mock/social'

// VITE_API_MODE=http talks to backend/ through the Vite proxy; anything else uses in-browser mocks.
const live = import.meta.env.VITE_API_MODE === 'http'
const source = live ? httpApi : mockApi

/** The business cabinet: owners and cashiers of partner businesses. */
export const businessApi = live ? httpBusiness : mockBusiness

/** Friends, profile photo and comments. */
export const socialApi = live ? httpSocial : mockSocial
export { SocialError } from './http/social'

export const api = {
  getPlaces: source.getPlaces,
  getPlace: source.getPlace,
  getMe: source.getMe,
  getStamps: source.getStamps,
  getChallenges: source.getChallenges,
  getRewards: source.getRewards,
  getRoutes: source.getRoutes,
  getRoute: source.getRoute,
  starRoute: source.starRoute,
  unstarRoute: source.unstarRoute,
  getTop: source.getTop,
  getSeason: source.getSeason,
  updateMyName: source.updateMyName,
  deleteAccount: source.deleteAccount,
  claimReward: source.claimReward,
  getMyCard: source.getMyCard,
  scanCard: source.scanCard,
  redeemCoupon: source.redeemCoupon,
  reportContent: source.reportContent,
  getAnnouncements: source.getAnnouncements,
  votePlace: source.votePlace,
  unvotePlace: source.unvotePlace,
  submitReceipt: source.submitReceipt,
  getReceipts: source.getReceipts,
  getConsent: source.getConsent,
  giveConsent: source.giveConsent,
  checkIn: source.checkIn,
  flushQueuedCheckins: source.flushQueuedCheckins,
  getNotifications: source.getNotifications,
  getUnreadCount: source.getUnreadCount,
  markNotificationsRead: source.markNotificationsRead,
  getXpEvents: source.getXpEvents,
  getMyDiscounts: source.getMyDiscounts,
}
