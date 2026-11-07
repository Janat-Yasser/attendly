# Attendly

**Class attendance for schools, with separate views for admins, teachers and students.**

Admins set up teachers, students and classes. Teachers take attendance for a class in a few taps. Students see their own record and how close they are to each class's absence limit. Students who are getting close are flagged early, and nobody is dropped automatically.

[![CI](https://github.com/Janat-Yasser/attendly/actions/workflows/ci.yml/badge.svg)](https://github.com/Janat-Yasser/attendly/actions/workflows/ci.yml)
![HTML](https://img.shields.io/badge/HTML-CSS-E34F26?logo=html5&logoColor=white)
![JS](https://img.shields.io/badge/vanilla-JavaScript-F7DF1E?logo=javascript&logoColor=black)
![PHP](https://img.shields.io/badge/API-PHP%208%20%2B%20MySQL-777BB4?logo=php&logoColor=white)

![Admin dashboard](docs/admin-dashboard.png)

## Try it

**[Open the live demo](https://janat-yasser.github.io/attendly/)** and pick a role on the sign-in screen. Or open `index.html` through any static server, for example `npx serve .`. Without PHP, the app runs in **demo mode**: the same pages and rules on sample data that stays in your browser. **Reset demo** at the top puts the sample data back.

To run it for real with PHP and MySQL, see [Run with the PHP backend](#run-with-the-php-backend).

## What each role can do

| Role | Can do |
|---|---|
| **Admin** | School dashboard with the 30-day attendance rate and every student at risk or over a limit. Add teachers and students (single or CSV import), reset passwords, create classes, enrol and remove students, export CSVs. |
| **Teacher** | Their own classes only. Take or edit attendance for any past date, see each student's absence rate against the limit, excuse absences, mark a lecture as cancelled, and download a monthly CSV report. |
| **Student** | Their own classes: present/absent/excused counts, absence rate, and a warning when they're close to the limit. Their full attendance history. |

| Take attendance | Student view |
|---|---|
| ![Take attendance](docs/take-attendance.png) | ![Student view](docs/student-view.png) |

## How the absence rules work

- **Absence rate** = absent ÷ (present + absent). Excused sessions don't count either way.
- **At risk** means the rate has reached 80% of the class limit, for example 20% when the limit is 25%.
- **Over the limit** applies only once the class has met at least 4 times. Missing the very first lecture doesn't read as "100% absent".
- Nobody is removed automatically. Teachers and admins see the flag and decide.

The same rules run in `config.php` (`standingFrom`) and in the demo backend, and the API tests check them.

## Accounts and security

- No self sign-up. Admins create accounts, and each new account gets a generated one-time password that is shown once. The user must choose their own password, at least 10 characters, the first time they sign in.
- Passwords are hashed with `password_hash` on the server and PBKDF2 in demo mode. They are never stored as plain text.
- Every endpoint checks the role and the ownership. Teachers can only see and change their own classes, and students can only see their own record.
- Sessions use an HttpOnly, SameSite cookie and expire after an hour of inactivity. CORS is closed unless you set `ALLOWED_ORIGIN`.
- Database errors are logged rather than shown to users. Everything the app displays is inserted as text, never as HTML. CSV exports neutralise spreadsheet formulas.

## Run with the PHP backend

You need PHP 8.1+ with `pdo_mysql`, and MySQL 8 or MariaDB 10.5+. XAMPP works.

```bash
mysql -u root -p < database/schema.sql      # creates the "attendly" database
cp .env.example .env                        # then set DB_USER / DB_PASS
php database/setup.php                      # creates the first admin account
php -S localhost:8000                       # or put the folder in XAMPP's htdocs
```

Open http://localhost:8000 and sign in as the admin. The app notices the PHP API and switches to server mode by itself. To force a mode, set `MODE` in `js/config.js`.

### Tests

`tests/api.test.mjs` runs end-to-end against a running server with a fresh database. It covers permissions between teachers, students and admins, the absence rules, one-time passwords, excusing absences, cancelling lectures and deleting accounts.

```bash
node tests/api.test.mjs http://localhost:8000 <admin email> <admin password>
```

## Project layout

```
index.html              app shell
css/style.css
js/
  config.js             mode (auto / server / demo) and shared limits
  api.js                the only place pages get data from
  demo-backend.js       the API's endpoints and rules, in the browser
  ui.js                 element builder, modal, toast, formatting
  app.js                session, router, role-based navigation
  pages/                sign-in, admin, classes and attendance, student
api/                    PHP endpoints: auth, teachers, students, classes, attendance
config.php              settings, DB connection, auth and attendance helpers
database/schema.sql     MySQL schema
database/setup.php      creates the first admin
tests/api.test.mjs      API tests (Node 18+)
```

## Roadmap

- [ ] Face check-in in the browser: students opt in and register a face descriptor (not a photo); the teacher's camera marks recognised students present. It will include an evaluation of false accept/reject rates on a consented test set.
- [ ] Rotating QR code check-in as a fallback
- [ ] Students upload a note to request an excused absence
- [ ] Teacher analytics: per-class heatmap and weekly trend

## License

© 2026 Janat Yasser. All rights reserved. See [LICENSE](LICENSE).
