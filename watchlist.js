import mongoose from 'mongoose';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });

const MONGODB_URI = process.env.MONGODB_URI;

if (!MONGODB_URI) {
  throw new Error('Please define the MONGODB_URI environment variable');
}

const MovieSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  username: { type: String, default: 'Horror Fan' },
  tmdbId: { type: Number, required: true },
  title: { type: String, required: true },
  posterPath: String,
  releaseDate: String,
  overview: { type: String, default: '' },
  userRating: { type: Number, min: 1, max: 5, default: null },
  reviewText: { type: String, default: '', maxlength: 1000 },
  isWatched: { type: Boolean, default: false },
  savedAt: { type: Date, default: Date.now }
});

// Each user can save/rate a given TMDB film once
MovieSchema.index({ userId: 1, tmdbId: 1 }, { unique: true });

const Movie = mongoose.models.Movie || mongoose.model('Movie', MovieSchema, 'Watchlist');

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(MONGODB_URI);
    }

    if (req.method === 'GET') {
      const { userId } = req.query;
      if (!userId) {
        return res.status(400).json({ error: 'userId query parameter is required' });
      }

      const movies = await Movie.find({ userId }).sort({ savedAt: -1 });
      return res.status(200).json(movies);
    }

    if (req.method === 'POST') {
      const { userId, username, tmdbId, title, posterPath, releaseDate, overview } = req.body;

      if (!userId) {
        return res.status(401).json({ error: 'Authentication required (missing userId)' });
      }
      if (!tmdbId || !title) {
        return res.status(400).json({ error: 'tmdbId and title are required' });
      }

      const numericTmdbId = Number(tmdbId);
      const existingMovie = await Movie.findOne({ userId, tmdbId: numericTmdbId });

      if (existingMovie) {
        return res.status(200).json({
          success: true,
          message: 'Movie already in watchlist',
          movie: existingMovie,
          duplicate: true
        });
      }

      const newMovie = new Movie({
        userId,
        username: username || 'Horror Fan',
        tmdbId: numericTmdbId,
        title,
        posterPath,
        releaseDate,
        overview: overview || ''
      });

      const savedMovie = await newMovie.save();
      return res.status(201).json({ success: true, movie: savedMovie, duplicate: false });
    }

    if (req.method === 'PATCH') {
      const { id, userId, tmdbId, userRating, reviewText, username } = req.body;

      if (!userId) {
        return res.status(401).json({ error: 'Authentication required (missing userId)' });
      }
      if (!id && !tmdbId) {
        return res.status(400).json({ error: 'Movie id or tmdbId is required to update item' });
      }

      const updateFields = {};

      if (userRating !== undefined) {
        if (userRating === null || userRating === '') {
          updateFields.userRating = null;
        } else {
          const num = Number(userRating);
          if (!Number.isInteger(num) || num < 1 || num > 5) {
            return res.status(400).json({ error: 'userRating must be an integer between 1 and 5, or null to clear' });
          }
          updateFields.userRating = num;
        }
      }

      if (reviewText !== undefined) {
        if (typeof reviewText !== 'string' || reviewText.length > 1000) {
          return res.status(400).json({ error: 'reviewText must be a string up to 1000 characters' });
        }
        updateFields.reviewText = reviewText.trim();
      }

      if (username) {
        updateFields.username = username;
      }

      const filter = id
        ? { _id: id, userId }
        : { userId, tmdbId: Number(tmdbId) };

      const updatedMovie = await Movie.findOneAndUpdate(
        filter,
        { $set: updateFields },
        { new: true }
      );

      if (!updatedMovie) {
        return res.status(404).json({ error: 'Watchlist movie not found for this user' });
      }

      return res.status(200).json({ success: true, movie: updatedMovie });
    }

    if (req.method === 'DELETE') {
      const { id, userId, tmdbId } = req.query;

      if (!userId) {
        return res.status(401).json({ error: 'Authentication required (missing userId)' });
      }
      if (!id && !tmdbId) {
        return res.status(400).json({ error: 'Movie id or tmdbId is required for deletion' });
      }

      const filter = id
        ? { _id: id, userId }
        : { userId, tmdbId: Number(tmdbId) };

      const deletedMovie = await Movie.findOneAndDelete(filter);

      if (!deletedMovie) {
        return res.status(404).json({ error: 'Watchlist movie not found for this user' });
      }

      return res.status(200).json({ success: true, message: 'Movie deleted successfully' });
    }

    return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ error: 'Movie already exists in this user\'s watchlist' });
    }
    console.error("Database error:", error);
    return res.status(500).json({ error: 'Internal Server Error' });
  }
}
