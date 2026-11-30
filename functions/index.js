const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {initializeApp} = require("firebase-admin/app");
const {getAuth} = require("firebase-admin/auth");
const {
  getFirestore,
  FieldValue,
} = require("firebase-admin/firestore");

initializeApp();

const db = getFirestore();
const adminAuth = getAuth();

const ADMIN_EMAILS = new Set([
  "hobbyplus312@gmail.com",
  "smagilov91@gmail.com",
]);

const OWNER_UID_FIELDS = [
  "userId",
  "uid",
  "ownerId",
  "authorId",
  "createdBy",
  "sellerId",
  "profileId",
  "accountId",
  "senderId",
  "receiverId",
];

const USER_COLLECTIONS = [
  "ads",
  "vip_ads",
  "vip_requests",
  "pendingAds",
  "favorites",
  "reports",
  "balance_requests",
  "wallet_transactions",
  "transactions",
  "notifications",
  "chats",
  "messages",
];

/**
 * Колдонуучуга тиешелүү документтерди толук өчүрөт.
 *
 * @param {string} collectionName Firestore коллекциясынын аты.
 * @param {string} uid Firebase Authentication UID.
 * @return {Promise<number>} Өчүрүлгөн документтердин саны.
 */
async function deleteOwnedDocs(collectionName, uid) {
  let count = 0;
  const seen = new Set();

  for (const field of OWNER_UID_FIELDS) {
    const snap = await db
        .collection(collectionName)
        .where(field, "==", uid)
        .get();

    for (const document of snap.docs) {
      if (seen.has(document.ref.path)) {
        continue;
      }

      seen.add(document.ref.path);

      // Документ жана анын subcollection'дары кошо өчөт.
      await db.recursiveDelete(document.ref);
      count++;
    }
  }

  return count;
}

exports.adminDeleteUserCompletely = onCall(
    {
      region: "us-central1",
      timeoutSeconds: 540,
      memory: "512MiB",
      maxInstances: 10,
    },
    async (request) => {
      /*
       * 1. Админ Firebase Authentication аркылуу
       * киргенин текшеребиз.
       */
      if (!request.auth) {
        throw new HttpsError(
            "unauthenticated",
            "Админ аккаунту менен кириңиз.",
        );
      }

      const token = request.auth.token || {};

      const callerEmail = String(token.email || "")
          .trim()
          .toLowerCase();

      /*
       * 2. Функцияны уруксат берилген админдер
       * гана иштете алат.
       */
      if (!ADMIN_EMAILS.has(callerEmail)) {
        throw new HttpsError(
            "permission-denied",
            "Бул аракет администраторго гана уруксат.",
        );
      }

      const requestData = request.data || {};
      const uid = String(requestData.uid || "").trim();

      if (!uid) {
        throw new HttpsError(
            "invalid-argument",
            "Колдонуучунун UID берилген жок.",
        );
      }

      /*
       * Кирип турган админ өзүнүн аккаунтун
       * кокусунан өчүрүп албасын.
       */
      if (uid === request.auth.uid) {
        throw new HttpsError(
            "failed-precondition",
            "Кирип турган админ аккаунтун өчүрүүгө болбойт.",
        );
      }

      const result = {
        uid: uid,
        firestore: {},
        userDocument: false,
        auth: false,
      };

      /*
       * 3. Колдонуучуга тиешелүү Firestore
       * документтерин тазалоо.
       */
      for (const collectionName of USER_COLLECTIONS) {
        try {
          const deletedCount = await deleteOwnedDocs(
              collectionName,
              uid,
          );

          result.firestore[collectionName] = deletedCount;
        } catch (error) {
          console.error(
              "Collection cleanup error:",
              collectionName,
              error,
          );

          throw new HttpsError(
              "internal",
              collectionName +
              " тазалоодо ката: " +
              String(error.message || error),
          );
        }
      }

      /*
       * 4. users/{uid} документин толугу менен
       * өчүрөбүз.
       *
       * recursiveDelete анын астындагы favorites
       * жана башка subcollection'дарды да тазалайт.
       */
      const userRef = db
          .collection("users")
          .doc(uid);

      try {
        await db.recursiveDelete(userRef);
        result.userDocument = true;
      } catch (error) {
        console.error(
            "User document cleanup error:",
            error,
        );

        throw new HttpsError(
            "internal",
            "users/" +
            uid +
            " тазаланган жок: " +
            String(error.message || error),
        );
      }

      /*
       * 5. Firebase Authentication аккаунтун
       * толугу менен өчүрөбүз.
       */
      try {
        await adminAuth.deleteUser(uid);
        result.auth = true;
      } catch (error) {
        if (error.code === "auth/user-not-found") {
          /*
           * Authentication'да аккаунт мурда эле
           * жок болсо, муну ката деп эсептебейбиз.
           */
          result.auth = true;
        } else {
          console.error(
              "Firebase Auth delete error:",
              error,
          );

          throw new HttpsError(
              "internal",
              "Authentication аккаунту өчүрүлгөн жок: " +
              String(error.message || error),
          );
        }
      }

      /*
       * 6. Админ журналга операцияны жазабыз.
       *
       * Колдонуучу өчүрүлгөндөн кийин да ким жана
       * качан өчүргөнүн админ журналдан көрүүгө болот.
       */
      try {
        await db
            .collection("admin_logs")
            .add({
              action: "Колдонуучу толук өчүрүлдү",
              message: "Колдонуучу толук өчүрүлдү",
              details: uid,
              adminEmail: callerEmail,
              deletedCollections: result.firestore,
              createdAt: FieldValue.serverTimestamp(),
            });
      } catch (error) {
        console.error(
            "Admin log error:",
            error,
        );
      }

      /*
       * 7. Frontend'ге ийгиликтүү жыйынтык
       * кайтарабыз.
       */
      return Object.assign(
          {
            ok: true,
          },
          result,
      );
    },
);
