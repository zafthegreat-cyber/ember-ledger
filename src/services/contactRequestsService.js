import { isSupabaseConfigured, supabase } from "../supabaseClient.js";
import { createContactRequestsService } from "../utils/contactRequests.mjs";

export const contactRequestsService = createContactRequestsService(isSupabaseConfigured ? supabase : null);
