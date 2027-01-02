# Automatic Google review replies

Google must approve your access first. Use the Google account that owns or manages the Health Space Business Profile.

1. At console.cloud.google.com create a project. Note its **project number**.
2. Ask for access: https://developers.google.com/my-business/content/prereqs (choose "Application for Basic API Access"). Google says it reviews requests within 14 days.
3. After approval, enable these in the project: *My Business Account Management API*, *My Business Business Information API*, *Google My Business API*. Set up the OAuth consent screen too.
4. At script.google.com make a **new** project. Paste `Code.gs`. In Project Settings tick "Show appsscript.json", paste that file as well, and set the Google Cloud project number.
5. Run `findLocation`, then `replyToReviews`. It emails you the replies it *would* post.
6. Happy with them? Change `LIVE = false` to `true`, then run `startAutoReply` once.
