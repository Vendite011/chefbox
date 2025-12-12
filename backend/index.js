import express from "express";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import bcrypt from "bcrypt";
import cors from "cors";

const app = express();
app.use(cors());
app.use(express.json());

const dbPromise = open({
  filename: "./recipeApp.db",
  driver: sqlite3.Database,
});

(async () => {
  const db = await dbPromise;
  
  await db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      photo_url TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Adiciona coluna photo_url se não existir (para bancos existentes)
  try {
    await db.run(`ALTER TABLE users ADD COLUMN photo_url TEXT DEFAULT ''`);
  } catch (e) {
    // Coluna já existe, ignorar erro
  }

  await db.run(`
    CREATE TABLE IF NOT EXISTS ratings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      rating INTEGER NOT NULL CHECK(rating >= 1 AND rating <= 5),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(recipe_id, user_id)
    )
  `);

  await db.run(`
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipe_id TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      user_name TEXT NOT NULL,
      comment TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.run(`
    CREATE TABLE IF NOT EXISTS pantry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      ingredient TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, ingredient)
    )
  `);

  await db.run(`
    CREATE TABLE IF NOT EXISTS favorites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      recipe_id TEXT NOT NULL,
      recipe_name TEXT NOT NULL,
      recipe_image TEXT NOT NULL,
      recipe_category TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, recipe_id)
    )
  `);

  await db.run(`
    CREATE TABLE IF NOT EXISTS shopping_list (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      ingredient TEXT NOT NULL,
      measure TEXT,
      recipe_name TEXT,
      checked INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, ingredient)
    )
  `);

  console.log("Banco SQLite pronto!");
})();

// =====================
// ROTAS DE USUÁRIO
// =====================
app.post("/signup", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ message: "Preencha todos os campos" });
  }
  try {
    const db = await dbPromise;
    const passwordHash = await bcrypt.hash(password, 10);
    const result = await db.run(
      "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
      [name, email, passwordHash]
    );
    res.json({ message: "Usuário cadastrado com sucesso!", user: { id: result.lastID, name, email } });
  } catch (err) {
    if (err.message.includes("UNIQUE constraint failed")) {
      res.status(400).json({ message: "Email já cadastrado" });
    } else {
      console.error(err);
      res.status(500).json({ message: "Erro ao cadastrar usuário" });
    }
  }
});

app.post("/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ message: "Preencha todos os campos" });
  }
  try {
    const db = await dbPromise;
    const user = await db.get("SELECT * FROM users WHERE email = ?", [email]);
    if (!user) {
      return res.status(400).json({ message: "Email não encontrado" });
    }
    const senhaCorreta = await bcrypt.compare(password, user.password_hash);
    if (!senhaCorreta) {
      return res.status(400).json({ message: "Senha incorreta" });
    }
    res.json({ message: "Login realizado com sucesso!", user: { id: user.id, name: user.name, email: user.email, photo_url: user.photo_url || '', created_at: user.created_at } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao fazer login" });
  }
});

app.get("/users", async (req, res) => {
  try {
    const db = await dbPromise;
    const users = await db.all("SELECT id, name, email, created_at FROM users");
    res.json(users);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar usuários" });
  }
});

// Atualizar perfil do usuário
app.patch("/users/:id", async (req, res) => {
  const { name, photo_url } = req.body;
  try {
    const db = await dbPromise;
    await db.run(
      "UPDATE users SET name = ?, photo_url = ? WHERE id = ?",
      [name, photo_url || '', req.params.id]
    );
    const user = await db.get("SELECT id, name, email, photo_url, created_at FROM users WHERE id = ?", [req.params.id]);
    res.json({ message: "Perfil atualizado!", user });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao atualizar perfil" });
  }
});

// Estatísticas do usuário
app.get("/users/:id/stats", async (req, res) => {
  try {
    const db = await dbPromise;
    const favorites = await db.get("SELECT COUNT(*) as count FROM favorites WHERE user_id = ?", [req.params.id]);
    const ratings = await db.get("SELECT COUNT(*) as count FROM ratings WHERE user_id = ?", [req.params.id]);
    const comments = await db.get("SELECT COUNT(*) as count FROM comments WHERE user_id = ?", [req.params.id]);
    res.json({
      favorites: favorites?.count || 0,
      ratings: ratings?.count || 0,
      comments: comments?.count || 0
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar estatísticas" });
  }
});

// =====================
// ROTAS DE AVALIAÇÃO
// =====================
app.post("/ratings", async (req, res) => {
  const { recipe_id, user_id, rating } = req.body;
  if (!recipe_id || !user_id || !rating) {
    return res.status(400).json({ message: "Dados incompletos" });
  }
  try {
    const db = await dbPromise;
    await db.run(`
      INSERT INTO ratings (recipe_id, user_id, rating) VALUES (?, ?, ?)
      ON CONFLICT(recipe_id, user_id) DO UPDATE SET rating = ?, created_at = CURRENT_TIMESTAMP
    `, [recipe_id, user_id, rating, rating]);
    res.json({ message: "Avaliação salva!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao salvar avaliação" });
  }
});

app.get("/ratings/:recipe_id", async (req, res) => {
  try {
    const db = await dbPromise;
    const result = await db.get(`
      SELECT AVG(rating) as average, COUNT(*) as total FROM ratings WHERE recipe_id = ?
    `, [req.params.recipe_id]);
    res.json({ average: result.average ? parseFloat(result.average.toFixed(1)) : 0, total: result.total || 0 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar avaliação" });
  }
});

app.post("/ratings/batch", async (req, res) => {
  const { recipe_ids } = req.body;
  if (!recipe_ids || !Array.isArray(recipe_ids) || recipe_ids.length === 0) {
    return res.json({});
  }
  try {
    const db = await dbPromise;
    const placeholders = recipe_ids.map(() => '?').join(',');
    const results = await db.all(`
      SELECT recipe_id, AVG(rating) as average, COUNT(*) as total
      FROM ratings WHERE recipe_id IN (${placeholders}) GROUP BY recipe_id
    `, recipe_ids);
    const ratingsMap = {};
    results.forEach(r => {
      ratingsMap[r.recipe_id] = { average: r.average ? parseFloat(r.average.toFixed(1)) : 0, total: r.total || 0 };
    });
    res.json(ratingsMap);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar avaliações" });
  }
});

app.get("/ratings/:recipe_id/user/:user_id", async (req, res) => {
  try {
    const db = await dbPromise;
    const result = await db.get(`SELECT rating FROM ratings WHERE recipe_id = ? AND user_id = ?`, [req.params.recipe_id, req.params.user_id]);
    res.json({ rating: result ? result.rating : 0 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar avaliação" });
  }
});

app.get("/top-rated", async (req, res) => {
  try {
    const db = await dbPromise;
    const results = await db.all(`
      SELECT recipe_id, AVG(rating) as average, COUNT(*) as total
      FROM ratings GROUP BY recipe_id HAVING total >= 1 ORDER BY average DESC, total DESC LIMIT 10
    `);
    res.json(results);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar top receitas" });
  }
});

// =====================
// ROTAS DE COMENTÁRIOS
// =====================
app.post("/comments", async (req, res) => {
  const { recipe_id, user_id, user_name, comment } = req.body;
  if (!recipe_id || !user_id || !user_name || !comment) {
    return res.status(400).json({ message: "Dados incompletos" });
  }
  try {
    const db = await dbPromise;
    await db.run(`INSERT INTO comments (recipe_id, user_id, user_name, comment) VALUES (?, ?, ?, ?)`, [recipe_id, user_id, user_name, comment]);
    res.json({ message: "Comentário adicionado!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao adicionar comentário" });
  }
});

app.get("/comments/:recipe_id", async (req, res) => {
  try {
    const db = await dbPromise;
    const comments = await db.all(`SELECT * FROM comments WHERE recipe_id = ? ORDER BY created_at DESC`, [req.params.recipe_id]);
    res.json(comments);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar comentários" });
  }
});

app.delete("/comments/:id", async (req, res) => {
  const { user_id } = req.body;
  try {
    const db = await dbPromise;
    await db.run(`DELETE FROM comments WHERE id = ? AND user_id = ?`, [req.params.id, user_id]);
    res.json({ message: "Comentário removido!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao remover comentário" });
  }
});

// =====================
// ROTAS DA DESPENSA (PANTRY)
// =====================
app.post("/pantry", async (req, res) => {
  const { user_id, ingredient } = req.body;
  if (!user_id || !ingredient) {
    return res.status(400).json({ message: "Dados incompletos" });
  }
  try {
    const db = await dbPromise;
    await db.run(`INSERT OR IGNORE INTO pantry (user_id, ingredient) VALUES (?, ?)`, [user_id, ingredient.toLowerCase().trim()]);
    res.json({ message: "Ingrediente adicionado!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao adicionar ingrediente" });
  }
});

app.get("/pantry/:user_id", async (req, res) => {
  try {
    const db = await dbPromise;
    const ingredients = await db.all(`SELECT ingredient, created_at FROM pantry WHERE user_id = ? ORDER BY ingredient ASC`, [req.params.user_id]);
    res.json(ingredients);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar despensa" });
  }
});

app.delete("/pantry/:user_id/:ingredient", async (req, res) => {
  try {
    const db = await dbPromise;
    await db.run(`DELETE FROM pantry WHERE user_id = ? AND ingredient = ?`, [req.params.user_id, decodeURIComponent(req.params.ingredient)]);
    res.json({ message: "Ingrediente removido!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao remover ingrediente" });
  }
});

app.delete("/pantry/:user_id", async (req, res) => {
  try {
    const db = await dbPromise;
    await db.run(`DELETE FROM pantry WHERE user_id = ?`, [req.params.user_id]);
    res.json({ message: "Despensa limpa!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao limpar despensa" });
  }
});

// =====================
// ROTAS DE FAVORITOS
// =====================
app.post("/favorites", async (req, res) => {
  const { user_id, recipe_id, recipe_name, recipe_image, recipe_category } = req.body;
  if (!user_id || !recipe_id || !recipe_name || !recipe_image) {
    return res.status(400).json({ message: "Dados incompletos" });
  }
  try {
    const db = await dbPromise;
    await db.run(
      `INSERT OR IGNORE INTO favorites (user_id, recipe_id, recipe_name, recipe_image, recipe_category) VALUES (?, ?, ?, ?, ?)`,
      [user_id, recipe_id, recipe_name, recipe_image, recipe_category || '']
    );
    res.json({ message: "Receita favoritada!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao favoritar receita" });
  }
});

app.get("/favorites/:user_id", async (req, res) => {
  try {
    const db = await dbPromise;
    const favorites = await db.all(
      `SELECT * FROM favorites WHERE user_id = ? ORDER BY created_at DESC`,
      [req.params.user_id]
    );
    res.json(favorites);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar favoritos" });
  }
});

app.get("/favorites/:user_id/:recipe_id", async (req, res) => {
  try {
    const db = await dbPromise;
    const favorite = await db.get(
      `SELECT * FROM favorites WHERE user_id = ? AND recipe_id = ?`,
      [req.params.user_id, req.params.recipe_id]
    );
    res.json({ isFavorite: !!favorite });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao verificar favorito" });
  }
});

app.delete("/favorites/:user_id/:recipe_id", async (req, res) => {
  try {
    const db = await dbPromise;
    await db.run(
      `DELETE FROM favorites WHERE user_id = ? AND recipe_id = ?`,
      [req.params.user_id, req.params.recipe_id]
    );
    res.json({ message: "Receita removida dos favoritos!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao remover favorito" });
  }
});

// =====================
// ROTAS DA LISTA DE COMPRAS
// =====================
app.post("/shopping", async (req, res) => {
  const { user_id, ingredient, measure, recipe_name } = req.body;
  if (!user_id || !ingredient) {
    return res.status(400).json({ message: "Dados incompletos" });
  }
  try {
    const db = await dbPromise;
    await db.run(
      `INSERT INTO shopping_list (user_id, ingredient, measure, recipe_name) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, ingredient) DO UPDATE SET measure = ?, recipe_name = ?`,
      [user_id, ingredient.toLowerCase().trim(), measure || '', recipe_name || '', measure || '', recipe_name || '']
    );
    res.json({ message: "Item adicionado à lista!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao adicionar item" });
  }
});

app.post("/shopping/batch", async (req, res) => {
  const { user_id, items } = req.body;
  if (!user_id || !items || !Array.isArray(items)) {
    return res.status(400).json({ message: "Dados incompletos" });
  }
  try {
    const db = await dbPromise;
    let added = 0;
    for (const item of items) {
      if (item.ingredient) {
        await db.run(
          `INSERT INTO shopping_list (user_id, ingredient, measure, recipe_name) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, ingredient) DO UPDATE SET measure = ?, recipe_name = ?`,
          [user_id, item.ingredient.toLowerCase().trim(), item.measure || '', item.recipe_name || '', item.measure || '', item.recipe_name || '']
        );
        added++;
      }
    }
    res.json({ message: `${added} itens adicionados à lista!`, added });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao adicionar itens" });
  }
});

app.get("/shopping/:user_id", async (req, res) => {
  try {
    const db = await dbPromise;
    const items = await db.all(
      `SELECT * FROM shopping_list WHERE user_id = ? ORDER BY checked ASC, ingredient ASC`,
      [req.params.user_id]
    );
    res.json(items);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao buscar lista de compras" });
  }
});

app.patch("/shopping/:id/toggle", async (req, res) => {
  try {
    const db = await dbPromise;
    await db.run(
      `UPDATE shopping_list SET checked = NOT checked WHERE id = ?`,
      [req.params.id]
    );
    res.json({ message: "Item atualizado!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao atualizar item" });
  }
});

app.delete("/shopping/:user_id/:id", async (req, res) => {
  try {
    const db = await dbPromise;
    await db.run(
      `DELETE FROM shopping_list WHERE id = ? AND user_id = ?`,
      [req.params.id, req.params.user_id]
    );
    res.json({ message: "Item removido!" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao remover item" });
  }
});

app.delete("/shopping/:user_id", async (req, res) => {
  try {
    const db = await dbPromise;
    const { checked_only } = req.query;
    if (checked_only === 'true') {
      await db.run(`DELETE FROM shopping_list WHERE user_id = ? AND checked = 1`, [req.params.user_id]);
      res.json({ message: "Itens comprados removidos!" });
    } else {
      await db.run(`DELETE FROM shopping_list WHERE user_id = ?`, [req.params.user_id]);
      res.json({ message: "Lista de compras limpa!" });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Erro ao limpar lista" });
  }
});

app.listen(5000, () => console.log("Servidor rodando na porta 5000"));