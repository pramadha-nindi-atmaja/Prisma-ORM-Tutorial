import express from "express";
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { body, validationResult } from "express-validator";

// ======================
// App & Config
// ======================
const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 3000;

// ======================
// Middleware
// ======================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ======================
// Helper: Async Handler
// ======================
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// ======================
// Helper: Validation
// ======================
const validate = (rules) => async (req, res, next) => {
  await Promise.all(rules.map((v) => v.run(req)));
  const errors = validationResult(req);
  if (errors.isEmpty()) return next();
  return res.status(400).json({ errors: errors.array() });
};

// ======================
// Validation Rules
// ======================
const userRules = [
  body("username").trim().isLength({ min: 3, max: 50 })
    .withMessage("Username must be 3-50 characters long"),
  body("password").isLength({ min: 8 })
    .withMessage("Password must be at least 8 characters long")
];

const profileRules = [
  body("email").isEmail().withMessage("Invalid email format"),
  body("name").optional().trim(),
  body("address").trim().notEmpty().withMessage("Address is required"),
  body("phone").trim().isMobilePhone("any").withMessage("Invalid phone number"),
];

const categoryRules = [
  body("name").trim().notEmpty().withMessage("Category name is required")
];

const postRules = [
  body("title").trim().notEmpty().withMessage("Title is required"),
  body("content").optional(),
  body("published").optional().isBoolean(),
  body("authorId").isInt().withMessage("Valid author ID is required"),
];

// ======================
// Utility: Security
// ======================
const hashPassword = async (password) => {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
};

// ======================
// Controllers
// ======================

// User Controller
const UserController = {
  create: asyncHandler(async (req, res) => {
    const { username, password } = req.body;

    const existing = await prisma.user.findUnique({ where: { username } });
    if (existing) return res.status(409).json({ error: "Username already exists" });

    const hashedPassword = await hashPassword(password);
    const user = await prisma.user.create({
      data: { username, password: hashedPassword },
      select: { id: true, username: true },
    });

    res.status(201).json(user);
  }),

  update: asyncHandler(async (req, res) => {
    const { id, username, password } = req.body;
    const updateData = {};

    if (username) updateData.username = username;
    if (password) updateData.password = await hashPassword(password);

    const updated = await prisma.user.update({
      where: { id: Number(id) },
      data: updateData,
      select: { id: true, username: true },
    });

    res.status(200).json(updated);
  }),

  remove: asyncHandler(async (req, res) => {
    const { id } = req.body;
    if (!id) return res.status(400).json({ error: "User ID is required" });

    const deleted = await prisma.user.delete({
      where: { id: Number(id) },
      select: { id: true, username: true },
    });

    res.status(200).json(deleted);
  }),

  list: asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        username: true,
        createdAt: true,
        Post: { select: { id: true, title: true } },
      },
    });

    res.status(200).json(users);
  }),
};

// Profile Controller
const ProfileController = {
  create: asyncHandler(async (req, res) => {
    const { email, name, address, phone, userId } = req.body;

    const existing = await prisma.profile.findUnique({ where: { userId } });
    if (existing) return res.status(409).json({ error: "Profile already exists" });

    const profile = await prisma.profile.create({
      data: { email, name, address, phone, userId },
    });

    res.status(201).json(profile);
  }),

  get: asyncHandler(async (req, res) => {
    const data = await prisma.profile.findUnique({
      where: { id: 1 },
      include: { user: { select: { username: true } } },
    });

    res.status(200).json(data);
  }),
};

// Post Controller
const PostController = {
  create: asyncHandler(async (req, res) => {
    const { title, published = false, content, authorId, categoryId, assignedBy = "admin" } = req.body;

    const post = await prisma.$transaction(async (tx) => {
      const newPost = await tx.post.create({
        data: { title, published, content, authorId },
      });

      await tx.categoriesOnPosts.create({
        data: { postId: newPost.id, categoryId, assignedBy },
      });

      return newPost;
    });

    res.status(201).json(post);
  }),

  get: asyncHandler(async (req, res) => {
    const { id } = req.params;

    const post = await prisma.post.findUnique({
      where: { id: Number(id) },
      include: {
        author: { select: { username: true } },
        CategoriesOnPosts: { include: { category: true } },
      },
    });

    if (!post) return res.status(404).json({ error: "Post not found" });
    res.status(200).json(post);
  }),
};

// Category Controller
const CategoryController = {
  create: asyncHandler(async (req, res) => {
    const { name } = req.body;

    const existing = await prisma.category.findUnique({ where: { name } });
    if (existing) return res.status(409).json({ error: "Category already exists" });

    const category = await prisma.category.create({ data: { name } });
    res.status(201).json(category);
  }),
};

// ======================
// Routes
// ======================
app.post("/user", validate(userRules), UserController.create);
app.put("/user", validate([
  body("username").optional().trim().isLength({ min: 3, max: 50 }),
  body("password").optional().isLength({ min: 8 }),
]), UserController.update);
app.delete("/user", UserController.remove);
app.get("/users", UserController.list);

app.post("/profile", validate(profileRules), ProfileController.create);
app.get("/profile", ProfileController.get);

app.post("/category", validate(categoryRules), CategoryController.create);
app.post("/post", validate(postRules), PostController.create);
app.get("/post/:id", PostController.get);

// ======================
// Global Error Handler
// ======================
app.use((err, req, res, next) => {
  console.error("🔥 Error:", err.message);
  res.status(500).json({ error: "Internal server error" });
});

// ======================
// Start Server
// ======================
app.listen(PORT, () => {
  console.log(`✅ Server running on http://localhost:${PORT}`);
});

export default app;
