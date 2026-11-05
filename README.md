# F.A.R.C.E. Attendance System

**Classroom attendance with separate admin, teacher and student dashboards.**

F.A.R.C.E. is an attendance-management app for schools. Admins set up classes, teachers and students. Teachers take attendance per class. Students see their own record and attendance rate.

![HTML](https://img.shields.io/badge/HTML-CSS-E34F26?logo=html5&logoColor=white)
![JS](https://img.shields.io/badge/vanilla-JavaScript-F7DF1E?logo=javascript&logoColor=black)
![PHP](https://img.shields.io/badge/API-PHP%20%2B%20MySQL-777BB4?logo=php&logoColor=white)

---

## Features

| Role | Can do |
|---|---|
| **Admin** | Dashboard with totals and attendance stats; manage classes, teachers and students; enrol and unenrol students in classes |
| **Teacher** | See assigned classes; take attendance for a class; review attendance history |
| **Student** | Personal dashboard; view attendance per class |

There's also sign-up and sign-in with role selection (student or teacher fields appear as needed), plus modals, a role-aware sidebar and stat cards.

## Run it

`index.html` is a complete, self-contained build that stores its data in the browser (`localStorage`). Open it directly, or serve the folder:

```bash
npx serve .
```

On first load it creates a demo admin account. See the seed data near the top of the `<script>` block in `index.html`.

## Project layout

```
index.html          ← self-contained app (UI + logic, localStorage)
css/  js/           ← the same app split into modules (pages/, components/, api.js, database.js)
api/                ← PHP + MySQL backend: auth, classes, students, attendance
config.php          ← DB / SMTP / upload settings (read from environment variables)
```

### Backend (work in progress)

The `api/` folder is a PHP/MySQL backend for the modular front-end. It includes endpoints for marking attendance in bulk and by face match (`mark_face`). The front-end currently runs on `localStorage` (`USE_LOCAL_STORAGE: true` in `js/config.js`), and face registration is stubbed: students show *Registered / Not registered*, but there's no camera capture yet.

To run the backend, serve the folder with PHP and MySQL (XAMPP works), create the `farce_attendance` database, and set the variables from `.env.example` as environment variables.

## Roadmap

- [ ] Connect the modular front-end to the PHP API (`USE_LOCAL_STORAGE: false`)
- [ ] Face capture in the browser (e.g. face-api.js) for check-in
- [ ] Database schema / migration file
- [ ] Move sign-in to the PHP API (it already uses `password_hash`); the demo keeps accounts in localStorage
- [ ] CSV export of attendance

## License

© 2026 Janat Yasser. All rights reserved. See [LICENSE](LICENSE).