// Backend/server/usableData.model.js
import mongoose from "mongoose";

// Super-loose schema: accept anything
const usableDataSchema = new mongoose.Schema(
  {},
  {
    strict: false,          // allow any fields
  }
);

// Explicitly use collection name "UsableData" (optional but nice)
const UsableData = mongoose.model("UsableData", usableDataSchema, "UsableData");

export default UsableData;

