// Copyright (c) 2026 Janat Yasser. All rights reserved.
// Attendly settings.
//
// MODE
//   'auto'   - use the PHP API if this folder is served by PHP, otherwise run the demo
//   'server' - always use the PHP API in api/
//   'demo'   - always run in the browser with sample data (nothing leaves the browser)
const CONFIG = {
    MODE: 'auto',
    API_URL: 'api',
    MIN_PASSWORD_LENGTH: 10,
    // Mirrors config.php: a student is only "over the limit" once a class has met this often
    MIN_SESSIONS_FOR_LIMIT: 4,
};
