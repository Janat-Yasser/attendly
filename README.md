<p align="center">
  <a href="https://janat-yasser.github.io/attendly/">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/pictures/hero-phone.svg">
    <img src="docs/pictures/hero.svg" width="880" alt="Attendly. Everyone here? A row of raised hands in colourful sleeves, each with a name on it: Farah, Laila, Mariam, Omar, Youssef, Ziad. Between them is one hand that is only a dashed outline. It belongs to Karim, who is missing. Attendance for a whole class in a few taps.">
  </picture>
  </a>
</p>

<p align="center">
  <a href="https://github.com/Janat-Yasser/attendly/actions/workflows/ci.yml"><img src="https://github.com/Janat-Yasser/attendly/actions/workflows/ci.yml/badge.svg" alt="Tests"></a>
</p>

<p align="center">
  <a href="https://janat-yasser.github.io/attendly/"><b>Try the demo</b></a> &nbsp;&nbsp;
  <a href="#three-ways-in">Three ways in</a> &nbsp;&nbsp;
  <a href="#a-line-not-a-trapdoor">The limit</a> &nbsp;&nbsp;
  <a href="#privacy-and-safety">Privacy</a> &nbsp;&nbsp;
  <a href="#run-it-for-a-real-school">Run it</a>
</p>

Attendly keeps attendance for a school. Teachers take the register, students see where they stand, and the office sees who needs a call before it's too late.

Open the [demo](https://janat-yasser.github.io/attendly/), pick a role on the sign-in screen, and look around. It has a small made-up school in it, and nothing you do leaves your browser. **Reset demo** at the top puts everything back.

## Three ways in

**The teacher** opens a class, marks who's missing, and taps *Mark the rest present*. Past days can still be changed, a sick note turns an absence into an excused one, and a cancelled lecture counts for nobody. Every month can be downloaded as a CSV.

![Taking attendance: one row per student, with buttons for present, absent and excused](docs/take-attendance.png)

**The student** sees their own classes and nobody else's: how much they missed, and how many more absences they can afford.

![A student's page: three classes, one of them marked at risk, with a note that one more absence would go over the limit](docs/student-view.png)

**The office** sees the whole school, starting with the students who need attention. This is also where classes are set up and accounts are made, one at a time or from a CSV.

![The admin's dashboard: students, teachers, classes, the attendance of the last 30 days, and the students over or close to a limit](docs/admin-dashboard.png)

## A line, not a trapdoor

<p align="center">
  <picture>
    <source media="(max-width: 640px)" srcset="docs/pictures/limit-phone.svg">
    <img src="docs/pictures/limit.svg" width="880" alt="A line, not a trapdoor. Attendly warns early. A teacher decides. Nobody is dropped automatically. Four students stand on a coloured floor, and a white line marks the absence limit of 20 percent. Hana missed 0 of 12 lectures and Adam 1 of 12: fine. Mariam missed 2 of 12: close, one more is too many. Ziad missed 4 of 12: over, time to talk.">
  </picture>
</p>

Every class has its own limit. The rules around it are meant to be fair:

- **Excused days don't count,** neither for a student nor against them. The rate is absent ÷ (present + absent).
- **The warning comes early,** at 80% of the limit. With a limit of 25%, that's at 20%.
- **Nobody is over the limit in the first weeks.** The class has to meet at least four times first. Otherwise missing the very first lecture would read as "100% absent".
- **The app only raises a flag.** What happens next is up to a person.

## Privacy and safety

- No self sign-up. Admins create accounts, and each new account gets a generated one-time password that is shown once. The user must choose their own password, at least 10 characters, the first time they sign in.
- Passwords are hashed with `password_hash` on the server and PBKDF2 in demo mode. They are never stored as plain text.
- Every endpoint checks the role and the ownership. Teachers can only see and change their own classes, and students can only see their own record.
- Sessions use an HttpOnly, SameSite cookie and expire after an hour of inactivity. CORS is closed unless you set `ALLOWED_ORIGIN`.
- Database errors are logged rather than shown to users. Everything the app displays is inserted as text, never as HTML. CSV exports neutralise spreadsheet formulas.

## Run it for a real school

You need PHP 8.1+ with `pdo_mysql`, and MySQL 8 or MariaDB 10.5+. XAMPP works.

```bash
mysql -u root -p < database/schema.sql      # creates the "attendly" database
cp .env.example .env                        # then set DB_USER and DB_PASS
php database/setup.php                      # creates the first admin
php -S localhost:8000                       # or put the folder in XAMPP's htdocs
```

Open http://localhost:8000 and sign in. The app notices the PHP side by itself. Without it (on any static server, or on GitHub Pages) it runs the demo: the same pages and the same rules, on sample data. You can force one or the other with `MODE` in `js/config.js`.

<details>
<summary><b>Tests</b></summary>

<br>

`tests/api.test.mjs` runs against a real server with a fresh database. It checks who may see and change what, the absence rules, one-time passwords, excused absences, cancelled lectures and deleted accounts. CI runs it on every pull request with PHP 8.3 and MariaDB 11.

```bash
node tests/api.test.mjs http://localhost:8000 <admin email> <admin password>
```

</details>

<details>
<summary><b>Project layout</b></summary>

<br>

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

The pages are plain HTML, CSS and JavaScript, without a framework or a build step. The absence rules are written twice, in `config.php` and in `js/demo-backend.js`, under the same name: `standingFrom`. The pictures on this page are drawn by `docs/draw/draw.mjs`.

</details>

## What's next

- **Checking in with your face,** for students who choose to. The app would store a description of the face, not a photo, and publish how often it's wrong.
- **A QR code that keeps changing,** for everyone else.
- **Sick notes** that students upload themselves.
- **A heatmap for teachers,** with the trend of every class.

© 2026 Janat Yasser. All rights reserved. See [LICENSE](LICENSE).
