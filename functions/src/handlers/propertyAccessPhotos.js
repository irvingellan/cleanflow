import { getStorage } from "firebase-admin/storage";
import { HttpsError } from "firebase-functions/v2/https";
import * as photos from "../propertyAccessPhotos.js";
import { db } from "../runtime/firebase.js";
import { organizationIdForRequest } from "../runtime/organization.js";

function privatePhotoCall(operation) {
  return async (request) => {
    try {
      return await operation(db, getStorage(), request, organizationIdForRequest(request));
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      // Provider errors may contain the private object path.
      throw new HttpsError("unavailable", "The access photo operation is temporarily unavailable.");
    }
  };
}

export const uploadPropertyAccessPhoto = privatePhotoCall(photos.uploadPropertyAccessPhoto);
export const removePropertyAccessPhoto = privatePhotoCall(photos.removePropertyAccessPhoto);
export const getPropertyAccessPhoto = privatePhotoCall(photos.getPropertyAccessPhoto);
export const getMyJobAccessPhoto = privatePhotoCall(photos.getMyJobAccessPhoto);
